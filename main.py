import os
import sys
import types
import cv2
import numpy as np
import base64
import json
import time
import torch

# PyTorch 2.6+ compatibility patch for YOLOv8 model loading
_orig_torch_load = torch.load
def _patched_torch_load(*args, **kwargs):
    if 'weights_only' not in kwargs:
        kwargs['weights_only'] = False
    return _orig_torch_load(*args, **kwargs)
torch.load = _patched_torch_load

# Mock matplotlib to bypass ft2font DLL load failure on systems
# without Visual C++ Redistributable. ultralytics imports matplotlib.pyplot
# at init but doesn't need it for inference.
if 'matplotlib' not in sys.modules:
    _mock_mpl = types.ModuleType('matplotlib')
    _mock_mpl.__version__ = '3.11.0'
    _mock_mpl.__path__ = []
    _mock_pyplot = types.ModuleType('matplotlib.pyplot')
    _mock_mpl.pyplot = _mock_pyplot
    sys.modules['matplotlib'] = _mock_mpl
    sys.modules['matplotlib.pyplot'] = _mock_pyplot

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from ultralytics import YOLO

app = FastAPI(title="Real-Time Object Detection API")

# Enable CORS for local testing
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize YOLOv8 model (Nano model for speed on CPU)
print("Loading YOLOv8 model...")
model = YOLO("yolov8n.pt")
print("Model loaded successfully.")

# Setup static files directory
static_dir = os.path.join(os.path.dirname(__file__), "static")
if not os.path.exists(static_dir):
    os.makedirs(static_dir)

# Serve static files at /static
app.mount("/static", StaticFiles(directory=static_dir), name="static")

@app.get("/")
async def read_index():
    return FileResponse(os.path.join(static_dir, "index.html"))

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    print("WebSocket client connected.")
    try:
        while True:
            # Receive text message (JSON containing image and config)
            data_text = await websocket.receive_text()
            start_time = time.time()
            
            try:
                payload = json.loads(data_text)
                image_b64 = payload.get("image")
                confidence_threshold = float(payload.get("confidence", 0.25))
                mode = payload.get("mode", "all")  # "all", "people", "custom"
                custom_classes = payload.get("classes", [])
                
                if not image_b64:
                    await websocket.send_text(json.dumps({"error": "No image data provided."}))
                    continue
                
                # Decode base64 image
                if "," in image_b64:
                    header, image_b64 = image_b64.split(",", 1)
                
                image_bytes = base64.b64decode(image_b64)
                np_arr = np.frombuffer(image_bytes, np.uint8)
                img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
                
                if img is None:
                    await websocket.send_text(json.dumps({"error": "Failed to decode image."}))
                    continue
                
                h, w, _ = img.shape
                
                # YOLOv8 inference
                # verbose=False reduces terminal logging
                results = model(img, conf=confidence_threshold, verbose=False)
                
                detections = []
                people_count = 0
                
                for result in results:
                    boxes = result.boxes
                    for box in boxes:
                        x1, y1, x2, y2 = box.xyxy[0].tolist()
                        conf = float(box.conf[0])
                        cls_id = int(box.cls[0])
                        class_name = model.names[cls_id]
                        
                        # Apply mode filters
                        if mode == "people" and class_name != "person":
                            continue
                        elif mode == "custom" and len(custom_classes) > 0 and class_name not in custom_classes:
                            continue
                        
                        if class_name == "person":
                            people_count += 1
                        
                        detections.append({
                            "box": [
                                int(x1),
                                int(y1),
                                int(x2),
                                int(y2)
                            ],
                            "class": class_name,
                            "confidence": conf
                        })
                
                inference_time_ms = int((time.time() - start_time) * 1000)
                
                # Send response back to frontend
                response = {
                    "detections": detections,
                    "people_count": people_count,
                    "inference_time_ms": inference_time_ms,
                    "frame_dim": [w, h]
                }
                
                await websocket.send_text(json.dumps(response))
                
            except json.JSONDecodeError:
                await websocket.send_text(json.dumps({"error": "Invalid JSON format."}))
            except Exception as e:
                await websocket.send_text(json.dumps({"error": f"Error processing frame: {str(e)}"}))
                
    except WebSocketDisconnect:
        print("WebSocket client disconnected.")
    except Exception as e:
        print(f"WebSocket connection error: {e}")
