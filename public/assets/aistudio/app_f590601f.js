const socket = io();

   const statusEl = document.getElementById('conn-status');
   socket.on('connect', () => statusEl.textContent = 'Status: CONNECTED to PC');
   socket.on('disconnect', () => statusEl.textContent = 'Status: DISCONNECTED');
   socket.on('connect_error', () => statusEl.textContent = 'Status: cannot reach PC');
   
// UI Elements
const pairingScreen = document.getElementById('pairing-screen');
const mainDashboard = document.getElementById('main-dashboard');
const pairInput = document.getElementById('pair-code-input');
const pairBtn = document.getElementById('pair-btn');
const pairError = document.getElementById('pair-error');

const statusIndicator = document.getElementById('status-indicator');
const statusText = document.getElementById('status-text');
const workspaceContainer = document.getElementById('workspace-buttons');
const editBtn = document.getElementById('edit-btn');
const modal = document.getElementById('editor-modal');
const editorContainer = document.getElementById('workspace-editor-container');
const appPickerModal = document.getElementById('app-picker-modal');
const appChipsContainer = document.getElementById('app-chips-container');

let currentWorkspaces = {};
let installedApps = [];
let activeInputForPicker = null;
let myToken = localStorage.getItem('pc_token'); // Check if we already paired

// Instant check to prevent the pairing screen from flashing
if (myToken) {
    pairingScreen.style.display = 'none';
    mainDashboard.style.display = 'block';
}

// 1. Connection Logic
socket.on('connect', () => {
    statusIndicator.classList.remove('offline');
    statusIndicator.classList.add('online');
    statusText.textContent = 'Online';

    if (myToken) {
        // We have a token, try to connect automatically
        socket.emit('verify_token', myToken);
    } else {
        // No token, show pairing screen
        pairingScreen.style.display = 'block';
        mainDashboard.style.display = 'none';
    }
});

socket.on('disconnect', () => {
    statusIndicator.classList.remove('online');
    statusIndicator.classList.add('offline');
    statusText.textContent = 'Offline';
});

// 2. Pairing Logic
pairBtn.addEventListener('click', () => {
    const code = pairInput.value.trim();
    if (code.length === 6) {
        socket.emit('request_pair', code);
    }
});

socket.on('pair_success', (token) => {
    myToken = token;
    localStorage.setItem('pc_token', token); // Save forever
    pairingScreen.style.display = 'none';
    mainDashboard.style.display = 'block';
    pairError.classList.remove('show');
});

socket.on('pair_failed', () => {
    pairError.classList.add('show');
    pairInput.value = '';
});

// 3. Dashboard Logic (Only runs if verified)
socket.on('verify_success', (workspaces) => {
    pairingScreen.style.display = 'none';
    mainDashboard.style.display = 'block';
    currentWorkspaces = workspaces;
    renderWorkspaces();
});

socket.on('verify_failed', () => {
    // Token was invalid (maybe deleted from PC)
    localStorage.removeItem('pc_token');
    myToken = null;
    pairingScreen.style.display = 'block';
    mainDashboard.style.display = 'none';
});

function renderWorkspaces() {
    workspaceContainer.innerHTML = '';
    Object.keys(currentWorkspaces).forEach(name => {
        const btn = document.createElement('button');
        btn.className = 'btn btn-workspace';
        btn.textContent = name;
        btn.onclick = () => {
            btn.textContent = 'Launching...';
            socket.emit('launch_workspace', name);
            setTimeout(() => { btn.textContent = name; }, 2000);
        };
        workspaceContainer.appendChild(btn);
    });
}

// 4. Editor & App Picker Logic (Same as before, but scoped to this user)
editBtn.onclick = () => {
    renderEditor();
    modal.classList.remove('hidden');
};

document.getElementById('close-modal').onclick = () => modal.classList.add('hidden');
document.getElementById('cancel-edit').onclick = () => {
    modal.classList.add('hidden');
    socket.emit('verify_token', myToken); // Reload original data
};

document.getElementById('add-workspace-btn').onclick = () => {
    const newName = `Workspace ${Object.keys(currentWorkspaces).length + 1}`;
    currentWorkspaces[newName] = [''];
    renderEditor();
};

document.getElementById('save-workspaces').onclick = () => {
    const updatedWorkspaces = {};
    document.querySelectorAll('.workspace-editor').forEach(editor => {
        const nameInput = editor.querySelector('.workspace-name-input');
        const newName = nameInput.value.trim();
        if (newName) {
            const itemInputs = editor.querySelectorAll('.item-input');
            const items = Array.from(itemInputs).map(input => input.value.trim()).filter(val => val !== '');
            updatedWorkspaces[newName] = items;
        }
    });
    currentWorkspaces = updatedWorkspaces;
    socket.emit('save_workspaces', currentWorkspaces);
};

socket.on('command_status', (data) => {
    if (data.success && data.message.includes('Saved')) {
        modal.classList.add('hidden');
    }
});

function renderEditor() {
    editorContainer.innerHTML = '';
    Object.keys(currentWorkspaces).forEach(workspaceName => {
        const workspaceDiv = document.createElement('div');
        workspaceDiv.className = 'workspace-editor';
        
        const headerDiv = document.createElement('div');
        headerDiv.className = 'workspace-header';
        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'workspace-name-input';
        nameInput.value = workspaceName;
        nameInput.dataset.originalName = workspaceName;
        
        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'btn-delete-workspace';
        deleteBtn.textContent = 'Delete';
        deleteBtn.onclick = () => {
            if (confirm(`Delete ${workspaceName}?`)) {
                delete currentWorkspaces[workspaceName];
                renderEditor();
            }
        };
        headerDiv.appendChild(nameInput);
        headerDiv.appendChild(deleteBtn);
        workspaceDiv.appendChild(headerDiv);
        
        const itemList = document.createElement('div');
        itemList.className = 'item-list';
        currentWorkspaces[workspaceName].forEach((item, index) => {
            itemList.appendChild(createItemRow(item, index));
        });
        workspaceDiv.appendChild(itemList);
        
        const addItemBtn = document.createElement('button');
        addItemBtn.className = 'btn-add-item';
        addItemBtn.textContent = '+ Add Website URL';
        addItemBtn.onclick = () => {
            currentWorkspaces[workspaceName].push('');
            renderEditor();
        };
        workspaceDiv.appendChild(addItemBtn);
        editorContainer.appendChild(workspaceDiv);
    });
}

function createItemRow(value, index) {
    const row = document.createElement('div');
    row.className = 'item-input-row';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'item-input';
    input.value = value;
    input.placeholder = 'Name, URL, or paste .exe path...';
    input.onchange = (e) => {
        const workspaceName = row.closest('.workspace-editor').querySelector('.workspace-name-input').value;
        currentWorkspaces[workspaceName][index] = e.target.value;
    };
    
    const appBtn = document.createElement('button');
    appBtn.className = 'btn-select-app';
    appBtn.textContent = '📱';
    appBtn.onclick = () => {
        activeInputForPicker = { row, index };
        // For now, just a simple prompt since we removed the scanner for simplicity
        const appName = prompt("Enter App Name (e.g., spotify, telegram):");
        if (appName) {
            input.value = appName;
            input.onchange();
        }
    };

    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn-remove-item';
    removeBtn.textContent = '×';
    removeBtn.onclick = () => {
        const workspaceName = row.closest('.workspace-editor').querySelector('.workspace-name-input').value;
        currentWorkspaces[workspaceName].splice(index, 1);
        renderEditor();
    };
    
    row.appendChild(input);
    row.appendChild(appBtn);
    row.appendChild(removeBtn);
    return row;
}

// Power Buttons
document.querySelectorAll('.btn-sleep, .btn-shutdown, .btn-restart, .btn-lock').forEach(btn => {
    btn.addEventListener('click', () => {
        const action = btn.textContent.trim().toLowerCase().replace(' ', '_');
        if (action === 'shut_down' || action === 'restart') {
            if (!confirm(`Are you sure?`)) return;
        }
        socket.emit('power_action', action);
        btn.textContent = 'Executing...';
        setTimeout(() => { btn.textContent = btn.className.replace('btn ', '').replace('-', ' ').toUpperCase(); }, 2000);
    });
});