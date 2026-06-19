// ============================================================
// FaceLink - Main Application Logic
// Handles face recognition camera loop, tabs, modals, and settings
// ============================================================

// Application State
const state = {
    stream: null,
    isModelLoaded: false,
    isRunning: false,
    isProcessingFrame: false,
    fpsLimit: 5,
    threshold: 0.55,
    useRearCamera: false,
    faceMatcher: null,
    frameCount: 0,
    fpsCalcTime: 0,
    actualFps: 0,
    animationFrameId: null,
    activeTab: 'tabCamera',
    selectedPersonId: null
};

// UI Elements
const el = {
    // Overlays
    modelLoadingOverlay: document.getElementById('modelLoadingOverlay'),
    modelLoadingStatus: document.getElementById('modelLoadingStatus'),
    loadingProgressFill: document.getElementById('loadingProgressFill'),

    // Top Bar Status
    statusDot: document.getElementById('statusDot'),
    statusText: document.getElementById('statusText'),

    // Camera Tab
    tabCamera: document.getElementById('tabCamera'),
    webcam: document.getElementById('webcam'),
    canvas: document.getElementById('canvasOverlay'),
    fpsVal: document.getElementById('fpsVal'),
    latencyVal: document.getElementById('latencyVal'),
    registeredCount: document.getElementById('registeredCount'),
    cameraPlaceholder: document.getElementById('cameraPlaceholder'),
    startCameraBtn: document.getElementById('startCameraBtn'),
    personCardSheet: document.getElementById('personCardSheet'),
    personCardContent: document.getElementById('personCardContent'),

    // People Tab
    tabPeople: document.getElementById('tabPeople'),
    peopleSearch: document.getElementById('peopleSearch'),
    peopleListCount: document.getElementById('peopleListCount'),
    exportBtn: document.getElementById('exportBtn'),
    importBtn: document.getElementById('importBtn'),
    importFileInput: document.getElementById('importFileInput'),
    peopleList: document.getElementById('peopleList'),
    addPersonFab: document.getElementById('addPersonFab'),

    // Settings Tab
    tabSettings: document.getElementById('tabSettings'),
    thresholdSlider: document.getElementById('thresholdSlider'),
    thresholdVal: document.getElementById('thresholdVal'),
    fpsLimitSlider: document.getElementById('fpsLimitSlider'),
    fpsLimitVal: document.getElementById('fpsLimitVal'),
    rearCameraToggle: document.getElementById('rearCameraToggle'),
    settingsExportBtn: document.getElementById('settingsExportBtn'),
    settingsImportBtn: document.getElementById('settingsImportBtn'),
    settingsImportFile: document.getElementById('settingsImportFile'),
    clearAllBtn: document.getElementById('clearAllBtn'),

    // Bottom Navigation
    navItems: document.querySelectorAll('.bottom-nav .nav-item'),

    // Details Modal
    personDetailModal: document.getElementById('personDetailModal'),
    personDetailBody: document.getElementById('personDetailBody'),
    personDetailFooter: document.getElementById('personDetailFooter'),
    closeDetailBtn: document.getElementById('closeDetailBtn')
};

// Canvas Context
const ctx = el.canvas.getContext('2d');

// --- AI MODEL LOADING ---

const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model';

async function loadModels() {
    try {
        el.modelLoadingOverlay.classList.remove('hidden');
        el.loadingProgressFill.style.width = '10%';
        el.modelLoadingStatus.textContent = 'AI 모델 다운로드 준비 중...';
        
        el.loadingProgressFill.style.width = '30%';
        el.modelLoadingStatus.textContent = '얼굴 감지 모델 로딩 중 (SSD Mobilenet)...';
        await faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL);
        
        el.loadingProgressFill.style.width = '60%';
        el.modelLoadingStatus.textContent = '얼굴 랜드마크 모델 로딩 중 (Face Landmark)...';
        await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
        
        el.loadingProgressFill.style.width = '90%';
        el.modelLoadingStatus.textContent = '얼굴 특징 추출 모델 로딩 중 (Face Recognition)...';
        await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
        
        el.loadingProgressFill.style.width = '100%';
        state.isModelLoaded = true;
        
        el.statusDot.className = 'status-dot ready';
        el.statusText.textContent = 'AI 준비됨';
        
        setTimeout(() => {
            el.modelLoadingOverlay.classList.add('hidden');
        }, 600);
    } catch (err) {
        console.error('Failed to load models:', err);
        el.modelLoadingStatus.textContent = `오류: ${err.message}. 새로고침 하십시오.`;
        el.statusDot.className = 'status-dot error';
        el.statusText.textContent = '오류 발생';
        alert(`모델 로딩 실패: ${err.message}. 네트워크 상태를 확인하고 다시 시도하세요.`);
    }
}

// --- DATABASE FACE MATCHER ---

async function refreshFaceMatcher() {
    try {
        const people = await faceLinkDB.getAllPeople();
        const labeledDescriptors = [];
        
        people.forEach(person => {
            if (person.descriptors && person.descriptors.length > 0) {
                const floatDescriptors = person.descriptors.map(d => new Float32Array(d));
                labeledDescriptors.push(new faceapi.LabeledFaceDescriptors(person.id, floatDescriptors));
            }
        });
        
        if (labeledDescriptors.length > 0) {
            state.faceMatcher = new faceapi.FaceMatcher(labeledDescriptors, state.threshold);
        } else {
            state.faceMatcher = null;
        }
        
        el.registeredCount.textContent = people.length;
    } catch (err) {
        console.error('Failed to refresh face matcher:', err);
    }
}

// --- WEBCAM STREAM HANDLING ---

async function startWebcam() {
    try {
        state.useRearCamera = el.rearCameraToggle.checked;
        const constraints = {
            video: {
                facingMode: state.useRearCamera ? 'environment' : 'user',
                width: { ideal: 640 },
                height: { ideal: 480 }
            },
            audio: false
        };
        
        state.stream = await navigator.mediaDevices.getUserMedia(constraints);
        el.webcam.srcObject = state.stream;
        
        await new Promise((resolve) => {
            el.webcam.onloadedmetadata = () => {
                resolve();
            };
        });
        
        el.webcam.play();
        
        resizeCanvas();
        window.addEventListener('resize', resizeCanvas);
        
        el.cameraPlaceholder.style.display = 'none';
        state.isRunning = true;
        
        detectFrame();
        return true;
    } catch (err) {
        console.error('Camera startup error:', err);
        alert(`카메라를 시작할 수 없습니다: ${err.message}\n카메라 권한을 확인해주세요.`);
        return false;
    }
}

function stopWebcam() {
    state.isRunning = false;
    if (state.stream) {
        state.stream.getTracks().forEach(track => track.stop());
        el.webcam.srcObject = null;
        state.stream = null;
    }
    
    if (state.animationFrameId) {
        cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = null;
    }
    
    window.removeEventListener('resize', resizeCanvas);
    el.cameraPlaceholder.style.display = 'flex';
    ctx.clearRect(0, 0, el.canvas.width, el.canvas.height);
}

function resizeCanvas() {
    el.canvas.width = el.webcam.clientWidth || el.webcam.videoWidth || 640;
    el.canvas.height = el.webcam.clientHeight || el.webcam.videoHeight || 480;
}

// --- DETECTION AND RECOGNITION LOOP ---

async function detectFrame() {
    if (!state.isRunning || !state.isModelLoaded || state.isProcessingFrame) {
        return;
    }
    
    if (el.webcam.readyState < 2) {
        state.animationFrameId = requestAnimationFrame(detectFrame);
        return;
    }
    
    state.isProcessingFrame = true;
    const startTime = performance.now();
    
    try {
        const detections = await faceapi.detectAllFaces(el.webcam)
            .withFaceLandmarks()
            .withFaceDescriptors();
            
        const latency = Math.round(performance.now() - startTime);
        el.latencyVal.textContent = `${latency}ms`;
        
        ctx.clearRect(0, 0, el.canvas.width, el.canvas.height);
        
        const frameW = el.webcam.videoWidth || 640;
        const frameH = el.webcam.videoHeight || 480;
        const scaleX = el.canvas.width / frameW;
        const scaleY = el.canvas.height / frameH;
        
        const people = await faceLinkDB.getAllPeople();
        
        detections.forEach(det => {
            const { x, y, width, height } = det.detection.box;
            const boxX = x * scaleX;
            const boxY = y * scaleY;
            const boxW = width * scaleX;
            const boxH = height * scaleY;
            
            let label = 'Unknown';
            let distance = 1.0;
            let matchPerson = null;
            
            if (state.faceMatcher) {
                const match = state.faceMatcher.findBestMatch(det.descriptor);
                distance = match.distance;
                if (match.label !== 'unknown') {
                    matchPerson = people.find(p => p.id === match.label);
                    if (matchPerson) {
                        label = matchPerson.name;
                        
                        if (state.selectedPersonId !== matchPerson.id) {
                            showPersonCard(matchPerson, distance);
                        }
                    }
                }
            }
            
            const color = label === 'Unknown' ? '#6366f1' : '#10b981';
            const glowColor = label === 'Unknown' ? 'rgba(99,102,241,0.2)' : 'rgba(16, 185, 129, 0.2)';
            
            ctx.shadowColor = color;
            ctx.shadowBlur = 6;
            ctx.strokeStyle = color;
            ctx.lineWidth = 3;
            ctx.strokeRect(boxX, boxY, boxW, boxH);
            
            ctx.shadowBlur = 0;
            ctx.fillStyle = glowColor;
            ctx.fillRect(boxX, boxY, boxW, boxH);
            
            const confPercent = Math.round((1 - distance) * 100);
            const labelText = label === 'Unknown' ? '미등록 인물' : `${label} (${confPercent}%)`;
            
            ctx.font = '600 12px Outfit, sans-serif';
            const textWidth = ctx.measureText(labelText).width;
            const tagHeight = 20;
            const tagY = boxY - tagHeight >= 0 ? boxY - tagHeight : boxY;
            
            ctx.fillStyle = color;
            ctx.fillRect(boxX, tagY, textWidth + 12, tagHeight);
            
            ctx.fillStyle = '#ffffff';
            ctx.fillText(labelText, boxX + 6, tagY + 14);
        });
        
        calculateFps();
        
    } catch (err) {
        console.error('Frame processing error:', err);
    }
    
    state.isProcessingFrame = false;
    
    if (state.isRunning) {
        const interval = 1000 / state.fpsLimit;
        setTimeout(() => {
            state.animationFrameId = requestAnimationFrame(detectFrame);
        }, interval);
    }
}

function calculateFps() {
    state.frameCount++;
    const now = performance.now();
    if (!state.fpsCalcTime) {
        state.fpsCalcTime = now;
    }
    const elapsed = now - state.fpsCalcTime;
    if (elapsed >= 1000) {
        state.actualFps = Math.round((state.frameCount * 1000) / elapsed);
        el.fpsVal.textContent = state.actualFps;
        state.frameCount = 0;
        state.fpsCalcTime = now;
    }
}

// --- PERSON CARD (BOTTOM SHEET) RENDERING ---

function showPersonCard(person, distance) {
    if (!person) return;
    state.selectedPersonId = person.id;
    
    const confPercent = Math.round((1 - distance) * 100);
    const photoSrc = (person.photos && person.photos.length > 0) ? person.photos[0] : 'https://via.placeholder.com/150';
    const tagsHTML = (person.interests || []).map(t => `<span class="card-tag">${t}</span>`).join('');
    
    el.personCardContent.innerHTML = `
        <div class="person-card-header">
            <img class="person-card-avatar" src="${photoSrc}" alt="${person.name}">
            <div>
                <div class="person-card-name">${person.name}</div>
                <div class="person-card-org">${person.organization || '소속 없음'}</div>
                <div class="person-card-match">일치도 ${confPercent}%</div>
            </div>
        </div>
        <div class="person-card-info">
            ${person.phone ? `
            <div class="info-row">
                <span class="info-icon">📞</span>
                <span class="info-value">${person.phone}</span>
            </div>` : ''}
            ${person.email ? `
            <div class="info-row">
                <span class="info-icon">✉️</span>
                <span class="info-value">${person.email}</span>
            </div>` : ''}
            ${person.industry ? `
            <div class="info-row">
                <span class="info-icon">💼</span>
                <span class="info-value">${person.industry}</span>
            </div>` : ''}
        </div>
        ${tagsHTML ? `<div class="person-card-tags">${tagsHTML}</div>` : ''}
    `;
    
    el.personCardSheet.classList.add('visible');
}

// --- PEOPLE LIST RENDERING ---

async function renderPeopleList(filterName = '') {
    try {
        const people = await faceLinkDB.getAllPeople();
        const searchVal = filterName.toLowerCase().trim();
        
        const filtered = people.filter(p => p.name.toLowerCase().includes(searchVal));
        
        el.peopleListCount.textContent = `${people.length}명 등록`;
        el.registeredCount.textContent = people.length;
        
        if (filtered.length === 0) {
            el.peopleList.innerHTML = `
                <div class="empty-state">
                    <span class="empty-icon">👥</span>
                    <p>${searchVal ? '검색 결과가 없습니다' : '등록된 인물이 없습니다'}</p>
                    <p class="empty-hint">${searchVal ? '다른 이름으로 검색해보세요' : '아래 + 버튼으로 인물을 등록하세요'}</p>
                </div>
            `;
            return;
        }
        
        el.peopleList.innerHTML = '';
        filtered.forEach(person => {
            const card = document.createElement('div');
            card.className = 'person-list-item';
            const photoSrc = (person.photos && person.photos.length > 0) ? person.photos[0] : 'https://via.placeholder.com/150';
            
            card.innerHTML = `
                <img class="list-item-avatar" src="${photoSrc}" alt="${person.name}">
                <div class="list-item-info">
                    <div class="list-item-name">${person.name}</div>
                    <div class="list-item-org">${person.organization || '소속 없음'} ${person.industry ? `· ${person.industry}` : ''}</div>
                </div>
                <div class="list-item-arrow">›</div>
            `;
            
            card.addEventListener('click', () => {
                showPersonDetailModal(person);
            });
            
            el.peopleList.appendChild(card);
        });
    } catch (err) {
        console.error('Failed to render people list:', err);
    }
}

// --- DETAILS MODAL ---

function showPersonDetailModal(person) {
    const photoSrc = (person.photos && person.photos.length > 0) ? person.photos[0] : 'https://via.placeholder.com/150';
    
    let photosHTML = '';
    if (person.photos && person.photos.length > 0) {
        photosHTML = `
            <div class="form-label" style="margin-top: 16px;">등록된 사진 (${person.photos.length}장)</div>
            <div class="photo-preview-grid">
                ${person.photos.map(photo => `
                    <div class="photo-preview-item">
                        <img src="${photo}" alt="${person.name}">
                    </div>
                `).join('')}
            </div>
        `;
    }

    const tagsHTML = (person.interests || []).map(t => `<span class="card-tag">${t}</span>`).join('');
    
    el.personDetailBody.innerHTML = `
        <div class="detail-avatar-section">
            <img class="detail-avatar" src="${photoSrc}" alt="${person.name}">
            <div class="detail-name">${person.name}</div>
            <div class="detail-org">${person.organization || '소속 없음'}</div>
        </div>
        <div class="detail-info-list">
            ${person.phone ? `
            <div class="detail-row">
                <div class="detail-icon">📞</div>
                <div>
                    <div class="detail-label">연락처</div>
                    <div class="detail-value">${person.phone}</div>
                </div>
            </div>` : ''}
            
            ${person.email ? `
            <div class="detail-row">
                <div class="detail-icon">✉️</div>
                <div>
                    <div class="detail-label">이메일</div>
                    <div class="detail-value">${person.email}</div>
                </div>
            </div>` : ''}
            
            ${person.industry ? `
            <div class="detail-row">
                <div class="detail-icon">💼</div>
                <div>
                    <div class="detail-label">업종</div>
                    <div class="detail-value">${person.industry}</div>
                </div>
            </div>` : ''}
        </div>
        
        ${tagsHTML ? `
        <div class="form-label" style="margin-top: 16px;">관심분야</div>
        <div class="detail-tags">${tagsHTML}</div>` : ''}
        
        ${photosHTML}
    `;
    
    el.personDetailFooter.innerHTML = `
        <div class="detail-actions">
            <button class="btn btn-outline" id="editPersonBtn" style="flex: 1;">📝 수정</button>
            <button class="btn btn-danger" id="deletePersonBtn" style="flex: 1;">🗑️ 삭제</button>
        </div>
    `;
    
    document.getElementById('editPersonBtn').addEventListener('click', () => {
        el.personDetailModal.classList.remove('active');
        document.body.style.overflow = '';
        registerModule.openModal(person);
    });
    
    document.getElementById('deletePersonBtn').addEventListener('click', async () => {
        if (confirm(`정말로 ${person.name}님의 정보를 삭제하시겠습니까?`)) {
            try {
                await faceLinkDB.deletePerson(person.id);
                el.personDetailModal.classList.remove('active');
                document.body.style.overflow = '';
                await refreshFaceMatcher();
                renderPeopleList();
            } catch (err) {
                alert(`삭제 실패: ${err.message}`);
            }
        }
    });
    
    el.personDetailModal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

// --- DATA IMPORT/EXPORT ---

async function exportDb() {
    try {
        const jsonString = await faceLinkDB.exportDatabase();
        const blob = new Blob([jsonString], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `facelink_db_${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    } catch (err) {
        alert(`내보내기 실패: ${err.message}`);
    }
}

async function handleImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const result = await faceLinkDB.importDatabase(e.target.result);
            alert(`가져오기 완료! (가져옴: ${result.imported}명, 건너뜀: ${result.skipped}명)`);
            await refreshFaceMatcher();
            renderPeopleList();
        } catch (err) {
            alert(`가져오기 실패: ${err.message}`);
        }
    };
    reader.readAsText(file);
}

async function clearDb() {
    if (confirm('정말로 모든 인물 데이터를 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.')) {
        try {
            await faceLinkDB.clearAll();
            alert('모든 데이터가 삭제되었습니다.');
            await refreshFaceMatcher();
            renderPeopleList();
        } catch (err) {
            alert(`삭제 실패: ${err.message}`);
        }
    }
}

// --- SETUP EVENT LISTENERS ---

function setupEventListeners() {
    // Tabs Navigation
    el.navItems.forEach(item => {
        item.addEventListener('click', () => {
            const tabId = item.dataset.tab;
            
            el.navItems.forEach(nav => nav.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
            
            item.classList.add('active');
            const activeTabEl = document.getElementById(tabId);
            activeTabEl.classList.add('active');
            
            state.activeTab = tabId;
            
            if (tabId !== 'tabCamera') {
                stopWebcam();
            }
        });
    });

    // Camera actions
    el.startCameraBtn.addEventListener('click', () => startWebcam());
    
    // Bottom sheet handle tap to slide down
    document.querySelector('.sheet-handle').addEventListener('click', () => {
        el.personCardSheet.classList.remove('visible');
        state.selectedPersonId = null;
    });

    // People search
    el.peopleSearch.addEventListener('input', (e) => {
        renderPeopleList(e.target.value);
    });

    // FAB click
    el.addPersonFab.addEventListener('click', () => {
        registerModule.openModal();
    });

    // Close Details Modal
    el.closeDetailBtn.addEventListener('click', () => {
        el.personDetailModal.classList.remove('active');
        document.body.style.overflow = '';
    });
    
    window.addEventListener('click', (e) => {
        if (e.target === el.personDetailModal) {
            el.personDetailModal.classList.remove('active');
            document.body.style.overflow = '';
        }
    });

    // Settings adjustments
    el.thresholdSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        state.threshold = val;
        el.thresholdVal.textContent = val.toFixed(2);
        if (state.faceMatcher) {
            state.faceMatcher.distanceThreshold = val;
        }
    });

    el.fpsLimitSlider.addEventListener('input', (e) => {
        const val = parseInt(e.target.value);
        state.fpsLimit = val;
        el.fpsLimitVal.textContent = val;
    });

    el.rearCameraToggle.addEventListener('change', async (e) => {
        state.useRearCamera = e.target.checked;
        if (state.isRunning) {
            stopWebcam();
            await startWebcam();
        }
    });

    // Data backups
    el.exportBtn.addEventListener('click', () => exportDb());
    el.settingsExportBtn.addEventListener('click', () => exportDb());

    el.importBtn.addEventListener('click', () => el.importFileInput.click());
    el.settingsImportBtn.addEventListener('click', () => el.settingsImportFile.click());

    el.importFileInput.addEventListener('change', (e) => handleImportFile(e.target.files[0]));
    el.settingsImportFile.addEventListener('change', (e) => handleImportFile(e.target.files[0]));

    el.clearAllBtn.addEventListener('click', () => clearDb());
}

// --- INITIALIZE APPLICATION ---

async function init() {
    try {
        await faceLinkDB.open();
        registerModule.init();
        setupEventListeners();
        
        await refreshFaceMatcher();
        await renderPeopleList();
        
        await loadModels();
    } catch (err) {
        console.error('Initialization error:', err);
        alert('앱 초기화 중 오류가 발생했습니다: ' + err.message);
    }
}

// Export app instance globally for registerModule callbacks
const app = {
    state,
    refreshFaceMatcher,
    renderPeopleList
};
window.app = app;

document.addEventListener('DOMContentLoaded', init);
