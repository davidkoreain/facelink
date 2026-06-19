// Application State
const state = {
    stream: null,
    socket: null,
    mode: 'all',
    confidence: 0.35,
    fpsLimit: 10,
    classes: [],
    isRunning: false,
    isProcessingFrame: false,
    lastFrameSentTime: 0,
    frameCount: 0,
    fpsCalcTime: 0,
    actualFps: 0
};

// UI Elements
const el = {
    webcam: document.getElementById('webcam'),
    canvas: document.getElementById('canvasOverlay'),
    startBtn: document.getElementById('startBtn'),
    toggleCamBtn: document.getElementById('toggleCamBtn'),
    streamPlaceholder: document.getElementById('streamPlaceholder'),
    connectionDot: document.getElementById('connectionDot'),
    connectionText: document.getElementById('connectionText'),
    fpsVal: document.getElementById('fpsVal'),
    latencyVal: document.getElementById('latencyVal'),
    peopleCounterVal: document.getElementById('peopleCounterVal'),
    totalDetectionsVal: document.getElementById('totalDetectionsVal'),
    detectionsList: document.getElementById('detectionsList'),
    confThresholdVal: document.getElementById('confThresholdVal'),
    confThresholdSlider: document.getElementById('confThresholdSlider'),
    fpsLimitVal: document.getElementById('fpsLimitVal'),
    fpsLimitSlider: document.getElementById('fpsLimitSlider'),
    customFilterGroup: document.getElementById('customFilterGroup'),
    filterPillsContainer: document.getElementById('filterPillsContainer'),
    consoleLogs: document.getElementById('consoleLogs'),
    clearLogsBtn: document.getElementById('clearLogsBtn')
};

// Offscreen canvas for downscaling frames
const offscreenCanvas = document.createElement('canvas');
offscreenCanvas.width = 640;
offscreenCanvas.height = 480;
const offscreenCtx = offscreenCanvas.getContext('2d');

// Canvas Context
const ctx = el.canvas.getContext('2d');

// --- HELPER FUNCTIONS ---

function logToConsole(message, type = 'info') {
    const entry = document.createElement('div');
    entry.className = `log-entry ${type}`;
    const timestamp = new Date().toLocaleTimeString();
    entry.textContent = `[${timestamp}] ${message}`;
    el.consoleLogs.appendChild(entry);
    el.consoleLogs.scrollTop = el.consoleLogs.scrollHeight;
    
    // Cap logs at 100 entries
    if (el.consoleLogs.children.length > 100) {
        el.consoleLogs.removeChild(el.consoleLogs.firstChild);
    }
}

function updateConnectionStatus(connected) {
    if (connected) {
        el.connectionDot.className = 'status-dot connected';
        el.connectionText.textContent = 'Connected';
    } else {
        el.connectionDot.className = 'status-dot disconnected';
        el.connectionText.textContent = 'Disconnected';
    }
}

// --- WEBCAM STREAM HANDLING ---

async function initWebcam() {
    try {
        logToConsole('Requesting camera access...', 'system');
        state.stream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 640 },
                height: { ideal: 480 },
                facingMode: 'user'
            },
            audio: false
        });
        
        el.webcam.srcObject = state.stream;
        
        // Wait for video metadata to load
        await new Promise((resolve) => {
            el.webcam.onloadedmetadata = () => {
                resolve();
            };
        });
        
        logToConsole('Webcam stream started successfully.', 'system');
        
        // Match canvas overlay coordinates to the visible webcam element size
        resizeCanvas();
        window.addEventListener('resize', resizeCanvas);
        
        // Hide placeholder
        el.streamPlaceholder.style.display = 'none';
        el.toggleCamBtn.disabled = false;
        state.isRunning = true;
        
        return true;
    } catch (err) {
        logToConsole(`Camera access error: ${err.message}`, 'alert');
        alert(`Failed to access webcam: ${err.message}. Please verify permissions.`);
        return false;
    }
}

function stopWebcam() {
    if (state.stream) {
        state.stream.getTracks().forEach(track => track.stop());
        el.webcam.srcObject = null;
        state.stream = null;
        logToConsole('Camera stream stopped.', 'system');
    }
    window.removeEventListener('resize', resizeCanvas);
    el.streamPlaceholder.style.display = 'flex';
    el.toggleCamBtn.disabled = true;
    state.isRunning = false;
    ctx.clearRect(0, 0, el.canvas.width, el.canvas.height);
}

function resizeCanvas() {
    el.canvas.width = el.webcam.clientWidth;
    el.canvas.height = el.webcam.clientHeight;
}

// --- WEBSOCKET CONNECTION & LOOP ---

function connectWebSocket() {
    const loc = window.location;
    const wsProto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProto}//${loc.host}/ws`;
    
    logToConsole(`Connecting to AI service at ${wsUrl}...`, 'system');
    state.socket = new WebSocket(wsUrl);
    
    state.socket.onopen = () => {
        logToConsole('AI WebSocket service connected.', 'system');
        updateConnectionStatus(true);
        // If webcam is already running, trigger processing
        if (state.isRunning) {
            sendFrame();
        }
    };
    
    state.socket.onclose = () => {
        logToConsole('AI WebSocket service disconnected. Retrying in 3s...', 'alert');
        updateConnectionStatus(false);
        state.socket = null;
        setTimeout(connectWebSocket, 3000);
    };
    
    state.socket.onerror = (err) => {
        logToConsole(`WebSocket connection error.`, 'alert');
    };
    
    state.socket.onmessage = (event) => {
        state.isProcessingFrame = false;
        
        if (!state.isRunning) return;
        
        try {
            const data = JSON.parse(event.data);
            if (data.error) {
                logToConsole(`Server Error: ${data.error}`, 'alert');
                return;
            }
            
            // Render bounding boxes & stats
            renderDetections(data);
            updateStats(data);
            
            // Calculate actual client FPS
            calculateFps();
            
            // Throttle and send the next frame
            const timeElapsed = Date.now() - state.lastFrameSentTime;
            const targetInterval = 1000 / state.fpsLimit;
            const delay = Math.max(0, targetInterval - timeElapsed);
            
            setTimeout(sendFrame, delay);
            
        } catch (err) {
            logToConsole(`Error parsing frame results: ${err.message}`, 'alert');
        }
    };
}

function sendFrame() {
    if (!state.isRunning || state.isProcessingFrame || !state.socket || state.socket.readyState !== WebSocket.OPEN) {
        return;
    }
    
    // Draw current webcam frame onto offscreen canvas (mirrored scale already handled by CSS, we draw normally here)
    offscreenCtx.drawImage(el.webcam, 0, 0, 640, 480);
    
    // Export offscreen canvas as JPEG data URL
    const imageQuality = 0.65; // Balanced for bandwidth & YOLO processing
    const dataUrl = offscreenCanvas.toDataURL('image/jpeg', imageQuality);
    
    const payload = {
        image: dataUrl,
        confidence: state.confidence,
        mode: state.mode,
        classes: state.classes
    };
    
    state.isProcessingFrame = true;
    state.lastFrameSentTime = Date.now();
    state.socket.send(jsonStringifySafe(payload));
}

function jsonStringifySafe(obj) {
    try {
        return JSON.stringify(obj);
    } catch (e) {
        return "";
    }
}

// --- RENDER & STATISTICS DRAWING ---

function renderDetections(data) {
    // Clear overlay
    ctx.clearRect(0, 0, el.canvas.width, el.canvas.height);
    
    const detections = data.detections || [];
    const frameW = data.frame_dim ? data.frame_dim[0] : 640;
    const frameH = data.frame_dim ? data.frame_dim[1] : 480;
    
    // Scale ratios from detection grid coordinates (640x480) to screen client coordinates
    const scaleX = el.canvas.width / frameW;
    const scaleY = el.canvas.height / frameH;
    
    detections.forEach(det => {
        const [x1, y1, x2, y2] = det.box;
        const boxX = x1 * scaleX;
        const boxY = y1 * scaleY;
        const boxW = (x2 - x1) * scaleX;
        const boxH = (y2 - y1) * scaleY;
        
        const isPerson = det.class === 'person';
        const color = isPerson ? '#10b981' : '#6366f1';
        const colorGlow = isPerson ? 'rgba(16, 185, 129, 0.25)' : 'rgba(99, 102, 241, 0.25)';
        
        // 1. Draw glowing bounding box
        ctx.shadowColor = color;
        ctx.shadowBlur = 6;
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.strokeRect(boxX, boxY, boxW, boxH);
        
        // Reset shadow for text
        ctx.shadowBlur = 0;
        
        // 2. Draw interior glow
        ctx.fillStyle = colorGlow;
        ctx.fillRect(boxX, boxY, boxW, boxH);
        
        // 3. Draw label background tag
        const confPercent = Math.round(det.confidence * 100);
        const labelText = `${det.class} ${confPercent}%`;
        
        ctx.font = '600 12px Outfit, sans-serif';
        const textWidth = ctx.measureText(labelText).width;
        const tagHeight = 20;
        
        ctx.fillStyle = color;
        // Check if box is close to top boundary to render tag inside or outside
        const tagY = boxY - tagHeight >= 0 ? boxY - tagHeight : boxY;
        
        // Rounded top corners or simple rect
        ctx.fillRect(boxX, tagY, textWidth + 12, tagHeight);
        
        // Draw text
        ctx.fillStyle = '#ffffff';
        ctx.fillText(labelText, boxX + 6, tagY + 14);
    });
}

function updateStats(data) {
    el.latencyVal.textContent = `${data.inference_time_ms}ms`;
    
    // People Counter
    const peopleCount = data.people_count || 0;
    const oldPeopleCount = parseInt(el.peopleCounterVal.textContent) || 0;
    el.peopleCounterVal.textContent = peopleCount;
    
    // Alert triggers
    if (peopleCount > oldPeopleCount) {
        logToConsole(`Person entered frame. Total count: ${peopleCount}`, 'detect');
    } else if (peopleCount < oldPeopleCount) {
        logToConsole(`Person left frame. Total count: ${peopleCount}`, 'info');
    }
    
    // Total detections
    const totalDetections = data.detections ? data.detections.length : 0;
    el.totalDetectionsVal.textContent = totalDetections;
    
    // Aggregate objects and counts
    const classCounts = {};
    if (data.detections) {
        data.detections.forEach(det => {
            classCounts[det.class] = (classCounts[det.class] || 0) + 1;
        });
    }
    
    // Render objects list
    el.detectionsList.innerHTML = '';
    const sortedClasses = Object.keys(classCounts).sort((a, b) => classCounts[b] - classCounts[a]);
    
    if (sortedClasses.length === 0) {
        el.detectionsList.innerHTML = '<div class="list-empty">No objects detected.</div>';
        return;
    }
    
    sortedClasses.forEach(cls => {
        const count = classCounts[cls];
        const isPerson = cls === 'person';
        
        const item = document.createElement('div');
        item.className = `det-item ${isPerson ? 'person' : ''}`;
        
        item.innerHTML = `
            <div class="det-item-info">
                <div class="det-item-dot"></div>
                <span class="det-name">${cls}</span>
            </div>
            <span class="det-count">x${count}</span>
        `;
        el.detectionsList.appendChild(item);
    });
}

function calculateFps() {
    state.frameCount++;
    const now = Date.now();
    if (!state.fpsCalcTime) {
        state.fpsCalcTime = now;
    }
    
    const timeDelta = now - state.fpsCalcTime;
    if (timeDelta >= 1000) {
        state.actualFps = (state.frameCount / (timeDelta / 1000)).toFixed(1);
        el.fpsVal.textContent = state.actualFps;
        state.frameCount = 0;
        state.fpsCalcTime = now;
    }
}

// --- INTERACTIVE EVENT BINDINGS ---

function bindEvents() {
    // Start button
    el.startBtn.addEventListener('click', async () => {
        const success = await initWebcam();
        if (success && state.socket && state.socket.readyState === WebSocket.OPEN) {
            sendFrame();
        }
    });
    
    // Pause / Toggle button
    el.toggleCamBtn.addEventListener('click', () => {
        if (state.isRunning) {
            stopWebcam();
            el.toggleCamBtn.querySelector('.text').textContent = 'Resume Camera';
            el.toggleCamBtn.querySelector('.icon').textContent = '▶️';
        } else {
            initWebcam().then(success => {
                if (success) {
                    el.toggleCamBtn.querySelector('.text').textContent = 'Pause Camera';
                    el.toggleCamBtn.querySelector('.icon').textContent = '⏸️';
                    if (state.socket && state.socket.readyState === WebSocket.OPEN) {
                        sendFrame();
                    }
                }
            });
        }
    });
    
    // Clear Logs button
    el.clearLogsBtn.addEventListener('click', () => {
        el.consoleLogs.innerHTML = '';
        logToConsole('Logs cleared.', 'system');
    });

    // Confidence Slider
    el.confThresholdSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        state.confidence = val;
        el.confThresholdVal.textContent = val.toFixed(2);
    });

    // FPS Limit Slider
    el.fpsLimitSlider.addEventListener('input', (e) => {
        const val = parseInt(e.target.value);
        state.fpsLimit = val;
        el.fpsLimitVal.textContent = val;
    });

    // Mode Buttons
    const modeBtns = document.querySelectorAll('.mode-btn');
    modeBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            modeBtns.forEach(b => b.classList.remove('active'));
            const targetBtn = e.currentTarget;
            targetBtn.classList.add('active');
            
            const selectedMode = targetBtn.dataset.mode;
            state.mode = selectedMode;
            
            logToConsole(`Switched detection mode to: ${selectedMode.toUpperCase()}`, 'system');
            
            // Show custom filters if custom mode selected
            if (selectedMode === 'custom') {
                el.customFilterGroup.style.display = 'block';
            } else {
                el.customFilterGroup.style.display = 'none';
            }
        });
    });

    // Custom Filter Pill Buttons
    const pills = document.querySelectorAll('.pill');
    pills.forEach(pill => {
        pill.addEventListener('click', (e) => {
            const targetPill = e.currentTarget;
            const targetClass = targetPill.dataset.class;
            
            targetPill.classList.toggle('selected');
            
            if (targetPill.classList.contains('selected')) {
                if (!state.classes.includes(targetClass)) {
                    state.classes.push(targetClass);
                }
                logToConsole(`Added filter: ${targetClass}`, 'info');
            } else {
                state.classes = state.classes.filter(cls => cls !== targetClass);
                logToConsole(`Removed filter: ${targetClass}`, 'info');
            }
        });
    });
}

// --- INITIALIZE ---
function init() {
    bindEvents();
    connectWebSocket();
}

// Start application
window.addEventListener('DOMContentLoaded', init);
