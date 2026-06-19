// ============================================================
// FaceLink - Person Registration Module
// Handles photo upload, face descriptor extraction, and saving
// ============================================================

const registerModule = {
    uploadedPhotos: [],   // { dataUrl, descriptor, file }
    isProcessing: false,

    /** Initialize the registration form events */
    init() {
        // Photo upload via file input
        const photoInput = document.getElementById('photoInput');
        const photoUploadArea = document.getElementById('photoUploadArea');

        if (photoUploadArea) {
            photoUploadArea.addEventListener('click', () => photoInput.click());
        }

        if (photoInput) {
            photoInput.addEventListener('change', (e) => this.handlePhotoUpload(e));
        }

        // Save button
        const saveBtn = document.getElementById('savePersonBtn');
        if (saveBtn) {
            saveBtn.addEventListener('click', () => this.savePerson());
        }

        // Cancel button
        const cancelBtn = document.getElementById('cancelRegisterBtn');
        if (cancelBtn) {
            cancelBtn.addEventListener('click', () => this.closeModal());
        }

        // Interest tags input
        const interestInput = document.getElementById('interestInput');
        if (interestInput) {
            interestInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    this.addInterestTag(interestInput.value.trim());
                    interestInput.value = '';
                }
            });
        }
    },

    /** Open registration modal (for new person or editing) */
    openModal(editPerson = null) {
        this.uploadedPhotos = [];
        this.clearForm();

        const modal = document.getElementById('registerModal');
        const modalTitle = document.getElementById('registerModalTitle');

        if (editPerson) {
            modalTitle.textContent = '인물 수정';
            document.getElementById('personName').value = editPerson.name || '';
            document.getElementById('personPhone').value = editPerson.phone || '';
            document.getElementById('personEmail').value = editPerson.email || '';
            document.getElementById('personOrg').value = editPerson.organization || '';
            document.getElementById('personIndustry').value = editPerson.industry || '';
            modal.dataset.editId = editPerson.id;

            // Restore interest tags
            if (editPerson.interests) {
                editPerson.interests.forEach(tag => this.addInterestTag(tag));
            }

            // Restore photos
            if (editPerson.photos && editPerson.descriptors) {
                for (let i = 0; i < editPerson.photos.length; i++) {
                    this.uploadedPhotos.push({
                        dataUrl: editPerson.photos[i],
                        descriptor: editPerson.descriptors[i] || null
                    });
                }
                this.renderPhotoPreview();
            }
        } else {
            modalTitle.textContent = '새 인물 등록';
            delete modal.dataset.editId;
        }

        modal.classList.add('active');
        document.body.style.overflow = 'hidden';
    },

    /** Close registration modal */
    closeModal() {
        const modal = document.getElementById('registerModal');
        modal.classList.remove('active');
        document.body.style.overflow = '';
        this.uploadedPhotos = [];
        this.clearForm();
    },

    /** Clear the registration form */
    clearForm() {
        document.getElementById('personName').value = '';
        document.getElementById('personPhone').value = '';
        document.getElementById('personEmail').value = '';
        document.getElementById('personOrg').value = '';
        document.getElementById('personIndustry').value = '';
        document.getElementById('interestInput').value = '';
        document.getElementById('interestTags').innerHTML = '';
        document.getElementById('photoPreviewGrid').innerHTML = '';
        document.getElementById('registerStatus').textContent = '';
        document.getElementById('registerStatus').className = 'register-status';
    },

    /** Handle photo file upload */
    async handlePhotoUpload(event) {
        const files = Array.from(event.target.files);
        if (files.length === 0) return;

        const statusEl = document.getElementById('registerStatus');

        // Limit to 5 total photos
        const remaining = 5 - this.uploadedPhotos.length;
        const toProcess = files.slice(0, remaining);

        if (files.length > remaining) {
            this.showStatus(`최대 5장까지 등록 가능합니다. ${remaining}장만 처리합니다.`, 'warning');
        }

        for (const file of toProcess) {
            try {
                this.showStatus(`사진 분석 중... (${file.name})`, 'processing');

                // Read file as data URL
                const dataUrl = await this.readFileAsDataURL(file);

                // Resize image for storage efficiency
                const resizedDataUrl = await this.resizeImage(dataUrl, 400);

                // Extract face descriptor
                const descriptor = await this.extractFaceDescriptor(dataUrl);

                if (!descriptor) {
                    this.showStatus(`⚠️ "${file.name}"에서 얼굴을 감지하지 못했습니다. 얼굴이 잘 보이는 사진을 사용해주세요.`, 'error');
                    continue;
                }

                this.uploadedPhotos.push({
                    dataUrl: resizedDataUrl,
                    descriptor: Array.from(descriptor) // Convert Float32Array to regular array
                });

                this.showStatus(`✅ 얼굴 감지 성공 (${this.uploadedPhotos.length}장)`, 'success');
            } catch (err) {
                console.error('Photo processing error:', err);
                this.showStatus(`❌ 사진 처리 실패: ${err.message}`, 'error');
            }
        }

        this.renderPhotoPreview();
        // Reset file input
        event.target.value = '';
    },

    /** Extract face descriptor from an image data URL */
    async extractFaceDescriptor(dataUrl) {
        // Create an image element
        const img = await faceapi.fetchImage(dataUrl);

        // Detect single face with landmarks and descriptor
        const detection = await faceapi.detectSingleFace(img)
            .withFaceLandmarks()
            .withFaceDescriptor();

        if (!detection) return null;

        return detection.descriptor; // Float32Array of 128 values
    },

    /** Read file as data URL */
    readFileAsDataURL(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsDataURL(file);
        });
    },

    /** Resize image to max dimension while maintaining aspect ratio */
    resizeImage(dataUrl, maxDim) {
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let w = img.width;
                let h = img.height;

                if (w > maxDim || h > maxDim) {
                    if (w > h) {
                        h = Math.round((h * maxDim) / w);
                        w = maxDim;
                    } else {
                        w = Math.round((w * maxDim) / h);
                        h = maxDim;
                    }
                }

                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL('image/jpeg', 0.85));
            };
            img.src = dataUrl;
        });
    },

    /** Render photo preview grid */
    renderPhotoPreview() {
        const grid = document.getElementById('photoPreviewGrid');
        grid.innerHTML = '';

        this.uploadedPhotos.forEach((photo, index) => {
            const item = document.createElement('div');
            item.className = 'photo-preview-item';
            item.innerHTML = `
                <img src="${photo.dataUrl}" alt="Photo ${index + 1}">
                <button class="photo-remove-btn" data-index="${index}">✕</button>
                <div class="photo-status ${photo.descriptor ? 'ok' : 'fail'}">
                    ${photo.descriptor ? '✓' : '✕'}
                </div>
            `;
            grid.appendChild(item);
        });

        // Bind remove buttons
        grid.querySelectorAll('.photo-remove-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const idx = parseInt(e.target.dataset.index);
                this.uploadedPhotos.splice(idx, 1);
                this.renderPhotoPreview();
            });
        });
    },

    /** Add an interest tag */
    addInterestTag(text) {
        if (!text) return;
        const container = document.getElementById('interestTags');

        // Check for duplicates
        const existing = container.querySelectorAll('.interest-tag');
        for (const el of existing) {
            if (el.dataset.value === text) return;
        }

        const tag = document.createElement('span');
        tag.className = 'interest-tag';
        tag.dataset.value = text;
        tag.innerHTML = `${text} <button class="tag-remove">&times;</button>`;
        tag.querySelector('.tag-remove').addEventListener('click', () => tag.remove());
        container.appendChild(tag);
    },

    /** Get current interest tags */
    getInterestTags() {
        const tags = document.querySelectorAll('#interestTags .interest-tag');
        return Array.from(tags).map(t => t.dataset.value);
    },

    /** Show status message */
    showStatus(message, type = 'info') {
        const statusEl = document.getElementById('registerStatus');
        statusEl.textContent = message;
        statusEl.className = `register-status ${type}`;
    },

    /** Save person to database */
    async savePerson() {
        const name = document.getElementById('personName').value.trim();

        if (!name) {
            this.showStatus('⚠️ 이름은 필수 입력 항목입니다.', 'error');
            return;
        }

        const validPhotos = this.uploadedPhotos.filter(p => p.descriptor);
        if (validPhotos.length === 0) {
            this.showStatus('⚠️ 얼굴이 감지된 사진이 최소 1장 필요합니다.', 'error');
            return;
        }

        this.showStatus('저장 중...', 'processing');

        const personData = {
            name: name,
            phone: document.getElementById('personPhone').value.trim(),
            email: document.getElementById('personEmail').value.trim(),
            organization: document.getElementById('personOrg').value.trim(),
            industry: document.getElementById('personIndustry').value.trim(),
            interests: this.getInterestTags(),
            photos: validPhotos.map(p => p.dataUrl),
            descriptors: validPhotos.map(p => p.descriptor)
        };

        try {
            const modal = document.getElementById('registerModal');
            const editId = modal.dataset.editId;

            if (editId) {
                await faceLinkDB.updatePerson(editId, personData);
                this.showStatus('✅ 인물 정보가 수정되었습니다.', 'success');
            } else {
                await faceLinkDB.addPerson(personData);
                this.showStatus('✅ 새 인물이 등록되었습니다.', 'success');
            }

            // Refresh the face matcher and people list
            if (typeof app !== 'undefined') {
                await app.refreshFaceMatcher();
                app.renderPeopleList();
            }

            // Close modal after a short delay
            setTimeout(() => this.closeModal(), 800);

        } catch (err) {
            console.error('Save error:', err);
            this.showStatus(`❌ 저장 실패: ${err.message}`, 'error');
        }
    }
};
