const socket = io();
const codeDisplay = document.getElementById('pairing-code-display');
const qrImage = document.getElementById('qr-image');
const deviceListContainer = document.getElementById('device-list-container');
const btnRegen = document.getElementById('btn-regen-code');

socket.on('connect', () => socket.emit('admin_get_data'));

socket.on('admin_data_update', (data) => {
    codeDisplay.textContent = data.code;
    const url = `http://${data.ip}:3000`;
    qrImage.src = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(url)}`;
    
    deviceListContainer.innerHTML = '';
    const devices = Object.entries(data.devices);
    if (devices.length === 0) {
        deviceListContainer.innerHTML = '<p style="color: var(--text-muted); text-align: center; padding: 20px;">No devices paired yet.</p>';
    } else {
        devices.forEach(([token, info]) => {
            const item = document.createElement('div');
            item.className = 'device-item';
            item.innerHTML = `<div class="device-info"><span class="device-token">Token: ${token.substring(0, 15)}...</span><span class="device-date">Connected: ${new Date(info.connectedAt).toLocaleString()}</span></div><button class="btn-unpair" data-token="${token}">Unpair</button>`;
            deviceListContainer.appendChild(item);
        });
        document.querySelectorAll('.btn-unpair').forEach(btn => btn.addEventListener('click', (e) => { if(confirm('Unpair?')) socket.emit('admin_unpair_device', e.target.getAttribute('data-token')); }));
    }
});
btnRegen.addEventListener('click', () => { if(confirm('Generate new code?')) socket.emit('admin_regenerate_code'); });