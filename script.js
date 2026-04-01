document.addEventListener('DOMContentLoaded', () => {
    // ===== State =====
    let sessionId = 'session_' + Date.now();
    let isStreaming = false;
    let uploadedFiles = []; // {filename, page_count, total_chars}

    // ===== DOM Elements =====
    const landingView = document.getElementById('landing-view');
    const chatView = document.getElementById('chat-view');
    const chatMessages = document.getElementById('chat-messages');
    const searchInputLanding = document.getElementById('search-input-landing');
    const searchInputChat = document.getElementById('search-input-chat');
    const submitLanding = document.getElementById('submit-landing');
    const submitChat = document.getElementById('submit-chat');
    const newThreadBtn = document.getElementById('new-thread-btn');
    const fileInput = document.getElementById('file-input');
    const uploadBtnLanding = document.getElementById('upload-btn-landing');
    const uploadBtnChat = document.getElementById('upload-btn-chat');
    const uploadedFilesLanding = document.getElementById('uploaded-files-landing');
    const uploadedFilesChat = document.getElementById('uploaded-files-chat');

    // ===== Sidebar Navigation =====
    const sidebarItems = document.querySelectorAll('.sidebar-item[data-page]');
    sidebarItems.forEach(item => {
        item.addEventListener('click', () => {
            sidebarItems.forEach(i => i.classList.remove('active'));
            item.classList.add('active');
        });
    });

    // ===== Auto-resize Textareas =====
    function autoResize(textarea) {
        textarea.style.height = 'auto';
        const maxH = 180;
        if (textarea.scrollHeight > maxH) {
            textarea.style.height = maxH + 'px';
            textarea.style.overflowY = 'auto';
        } else {
            textarea.style.height = textarea.scrollHeight + 'px';
            textarea.style.overflowY = 'hidden';
        }
    }

    [searchInputLanding, searchInputChat].forEach(input => {
        input.addEventListener('input', () => {
            autoResize(input);
            const btn = input === searchInputLanding ? submitLanding : submitChat;
            btn.classList.toggle('active', input.value.trim().length > 0);
        });
    });

    // ===== FILE UPLOAD =====

    // Click handlers for upload buttons
    uploadBtnLanding.addEventListener('click', () => fileInput.click());
    uploadBtnChat.addEventListener('click', () => fileInput.click());

    // File selected
    fileInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        fileInput.value = ''; // Reset for re-upload of same file
        await uploadFile(file);
    });

    // Drag & Drop on search boxes
    ['search-box-landing', 'search-box-chat'].forEach(id => {
        const box = document.getElementById(id);
        if (!box) return;

        box.addEventListener('dragover', (e) => {
            e.preventDefault();
            box.classList.add('drag-over');
        });

        box.addEventListener('dragleave', () => {
            box.classList.remove('drag-over');
        });

        box.addEventListener('drop', async (e) => {
            e.preventDefault();
            box.classList.remove('drag-over');
            const file = e.dataTransfer.files[0];
            if (file && file.name.toLowerCase().endsWith('.pdf')) {
                await uploadFile(file);
            }
        });
    });

    // Upload file to backend
    async function uploadFile(file) {
        if (!file.name.toLowerCase().endsWith('.pdf')) {
            showToast('Only PDF files are supported', 'error');
            return;
        }

        // Show upload overlay
        const overlay = document.createElement('div');
        overlay.className = 'upload-overlay';
        overlay.innerHTML = `
            <div class="upload-modal">
                <div class="upload-spinner"></div>
                <h3>Processing PDF...</h3>
                <p>${escapeHtml(file.name)}</p>
            </div>
        `;
        document.body.appendChild(overlay);

        try {
            const formData = new FormData();
            formData.append('file', file);
            formData.append('session_id', sessionId);

            const response = await fetch('/api/upload', {
                method: 'POST',
                body: formData
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || 'Upload failed');
            }

            // Update state
            uploadedFiles = data.documents;
            renderUploadedFiles();
            showToast(`${data.filename} uploaded — ${data.page_count} pages extracted`, 'success');

        } catch (error) {
            console.error('Upload error:', error);
            showToast(error.message, 'error');
        } finally {
            overlay.remove();
        }
    }

    // Remove uploaded file
    async function removeFile(filename) {
        try {
            await fetch('/api/documents/remove', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ session_id: sessionId, filename })
            });

            uploadedFiles = uploadedFiles.filter(f => f.filename !== filename);
            renderUploadedFiles();
        } catch (err) {
            console.error('Remove error:', err);
        }
    }

    // Render uploaded file chips
    function renderUploadedFiles() {
        const html = uploadedFiles.map(f => `
            <div class="file-chip">
                <svg class="file-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                    <polyline points="14 2 14 8 20 8"></polyline>
                </svg>
                <span class="file-name" title="${escapeHtml(f.filename)}">${escapeHtml(f.filename)}</span>
                <span class="file-meta">${f.page_count}p</span>
                <svg class="file-remove" onclick="window._removeFile('${escapeHtml(f.filename)}')" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
            </div>
        `).join('');

        uploadedFilesLanding.innerHTML = html;
        uploadedFilesChat.innerHTML = html;

        // Highlight upload buttons if files are present
        const hasFiles = uploadedFiles.length > 0;
        uploadBtnLanding.classList.toggle('has-files', hasFiles);
        uploadBtnChat.classList.toggle('has-files', hasFiles);
    }

    // Expose removeFile globally for inline onclick
    window._removeFile = removeFile;

    // ===== TOAST NOTIFICATIONS =====
    function showToast(message, type = 'info') {
        const toast = document.createElement('div');
        toast.style.cssText = `
            position: fixed;
            bottom: 24px;
            right: 24px;
            padding: 12px 20px;
            border-radius: 10px;
            font-size: 0.88rem;
            font-family: var(--font-main);
            color: #fff;
            z-index: 2000;
            animation: fadeIn 0.3s ease;
            max-width: 360px;
            box-shadow: 0 8px 32px rgba(0,0,0,0.4);
            background: ${type === 'success' ? 'rgba(74, 222, 128, 0.15)' : type === 'error' ? 'rgba(248, 113, 113, 0.15)' : 'rgba(32, 184, 205, 0.15)'};
            border: 1px solid ${type === 'success' ? 'rgba(74, 222, 128, 0.3)' : type === 'error' ? 'rgba(248, 113, 113, 0.3)' : 'rgba(32, 184, 205, 0.3)'};
        `;
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transition = 'opacity 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        }, 3500);
    }

    // ===== SUBMIT HANDLERS =====
    function handleSubmit(input) {
        const message = input.value.trim();
        if (!message || isStreaming) return;
        input.value = '';
        autoResize(input);
        const btn = input === searchInputLanding ? submitLanding : submitChat;
        btn.classList.remove('active');

        addUserMessage(message);
        streamResponse(message);
    }

    submitLanding.addEventListener('click', () => handleSubmit(searchInputLanding));
    submitChat.addEventListener('click', () => handleSubmit(searchInputChat));

    [searchInputLanding, searchInputChat].forEach(input => {
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(input);
            }
        });
    });

    // ===== NEW THREAD =====
    newThreadBtn.addEventListener('click', () => {
        sessionId = 'session_' + Date.now();
        chatMessages.innerHTML = '';
        uploadedFiles = [];
        renderUploadedFiles();
        switchToLandingView();

        fetch('/api/clear', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session_id: sessionId })
        }).catch(() => {});
    });

    // ===== VIEW SWITCHING =====
    function switchToChatView() {
        landingView.classList.add('hidden');
        chatView.classList.remove('hidden');
        searchInputChat.focus();
    }

    function switchToLandingView() {
        chatView.classList.add('hidden');
        landingView.classList.remove('hidden');
        searchInputLanding.value = '';
        searchInputLanding.focus();
    }

    // ===== ADD USER MESSAGE =====
    function addUserMessage(text) {
        const div = document.createElement('div');
        div.classList.add('message', 'user-message');

        // Show file context badge if files are uploaded
        let fileBadge = '';
        if (uploadedFiles.length > 0) {
            const names = uploadedFiles.map(f => f.filename).join(', ');
            fileBadge = `<div class="message-label" style="margin-top:8px; font-size:0.75rem;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                Using: ${escapeHtml(names)}
            </div>`;
        }

        div.innerHTML = `<div class="message-content">${escapeHtml(text)}</div>${fileBadge}`;
        chatMessages.appendChild(div);
        scrollToBottom();
    }

    // ===== ADD AI MESSAGE PLACEHOLDER =====
    function addAIMessagePlaceholder() {
        const div = document.createElement('div');
        div.classList.add('message', 'ai-message');
        div.id = 'ai-response-active';
        div.innerHTML = `
            <div class="message-label">
                <i data-lucide="sparkles"></i>
                Answer
            </div>
            <div class="message-content">
                <div class="typing-indicator">
                    <span></span><span></span><span></span>
                </div>
            </div>
        `;
        chatMessages.appendChild(div);
        lucide.createIcons({ nodes: [div] });
        scrollToBottom();
        return div;
    }

    // ===== STREAM RESPONSE =====
    async function streamResponse(message) {
        isStreaming = true;
        switchToChatView();

        const aiMsg = addAIMessagePlaceholder();
        const contentEl = aiMsg.querySelector('.message-content');
        let fullText = '';

        try {
            const response = await fetch('/api/chat/stream', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message, session_id: sessionId })
            });

            if (!response.ok) {
                const err = await response.json();
                throw new Error(err.error || 'Request failed');
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop();

                for (const line of lines) {
                    if (line.startsWith('data: ')) {
                        try {
                            const data = JSON.parse(line.slice(6));
                            if (data.error) throw new Error(data.error);
                            if (data.chunk) {
                                fullText += data.chunk;
                                contentEl.innerHTML = renderMarkdown(fullText);
                                scrollToBottom();
                            }
                        } catch (parseErr) {
                            if (parseErr.message && !parseErr.message.includes('Unexpected')) {
                                throw parseErr;
                            }
                        }
                    }
                }
            }

            contentEl.innerHTML = renderMarkdown(fullText);

        } catch (error) {
            console.error('Stream error:', error);
            contentEl.innerHTML = `
                <div style="color: #f87171; padding: 12px; background: rgba(248,113,113,0.08); border-radius: 8px; border: 1px solid rgba(248,113,113,0.2);">
                    <strong>Error:</strong> ${escapeHtml(error.message)}
                </div>
            `;
        } finally {
            aiMsg.removeAttribute('id');
            isStreaming = false;
            scrollToBottom();
        }
    }

    // ===== MARKDOWN =====
    function renderMarkdown(text) {
        if (typeof marked !== 'undefined') {
            marked.setOptions({ breaks: true, gfm: true, headerIds: false, mangle: false });
            return marked.parse(text);
        }
        return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
    }

    // ===== UTILITIES =====
    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    function scrollToBottom() {
        requestAnimationFrame(() => {
            chatMessages.scrollTop = chatMessages.scrollHeight;
        });
    }

    // ===== INIT =====
    searchInputLanding.focus();
    if (window.lucide) lucide.createIcons();
});
