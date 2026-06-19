/* ==========================================================================
   NEXUS SDR - JavaScript Logic
   ========================================================================== */

// UI Elements
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const backendUrlInput = document.getElementById('backendUrl');
const connectBtn = document.getElementById('connectBtn');
const freqInput = document.getElementById('freqInput');
const freqDownBtn = document.getElementById('freqDownBtn');
const freqUpBtn = document.getElementById('freqUpBtn');
const fftSelect = document.getElementById('fftSelect');
const waterfallSpeedInput = document.getElementById('waterfallSpeed');
const waterfallThemeSelect = document.getElementById('waterfallTheme');
const spectrumCanvas = document.getElementById('spectrumCanvas');
const waterfallCanvas = document.getElementById('waterfallCanvas');
const fpsVal = document.getElementById('fpsVal');
const currentModeVal = document.getElementById('currentModeVal');

// Canvas Contexts
const specCtx = spectrumCanvas.getContext('2d');
const wfCtx = waterfallCanvas.getContext('2d');

// State Variables
let socket = null;
let isConnected = false;
let currentCenterFreq = 100.0e6; // Hz
let currentSampleRate = 2.048e6; // Hz
let frameCount = 0;
let lastFpsUpdate = performance.now();
let lastConfigApplied = {};

// Color Palettes for Waterfall
const COLOR_THEMES = {
    rainbow: (val) => {
        // val: 0.0 (quiet) to 1.0 (strong)
        // Simple jet-like colormap
        if (val < 0.25) {
            // Blue to Cyan
            const factor = val / 0.25;
            return `rgb(0, ${Math.floor(factor * 255)}, 255)`;
        } else if (val < 0.5) {
            // Cyan to Green
            const factor = (val - 0.25) / 0.25;
            return `rgb(0, 255, ${Math.floor((1 - factor) * 255)})`;
        } else if (val < 0.75) {
            // Green to Yellow
            const factor = (val - 0.5) / 0.25;
            return `rgb(${Math.floor(factor * 255)}, 255, 0)`;
        } else {
            // Yellow to Red
            const factor = (val - 0.75) / 0.25;
            return `rgb(255, ${Math.floor((1 - factor) * 255)}, 0)`;
        }
    },
    plasma: (val) => {
        // Deep purple -> Pink -> Yellow/Orange
        const r = Math.floor(Math.pow(val, 1.5) * 255);
        const g = Math.floor(Math.pow(val, 3) * 150 + (val > 0.5 ? (val - 0.5) * 150 : 0));
        const b = Math.floor(Math.sin(val * Math.PI) * 100 + (1 - val) * 100 * (val < 0.8 ? 1 : 0));
        return `rgb(${r}, ${g}, ${b})`;
    },
    magma: (val) => {
        // Black -> Dark Purple -> Hot Red/Orange -> Yellow
        const r = Math.floor(Math.min(1.0, val * 1.5) * 255);
        const g = Math.floor(Math.min(1.0, Math.pow(val, 2.5) * 1.2) * 255);
        const b = Math.floor(Math.min(1.0, Math.pow(val, 4.0)) * 255);
        return `rgb(${r}, ${g}, ${b})`;
    },
    monochrome: (val) => {
        // Classic Green Phosphor
        const g = Math.floor(val * 255);
        return `rgb(0, ${g}, 0)`;
    }
};

// Start connection on page load
window.addEventListener('load', () => {
    initApp();
    connectWebSocket();
});

// Setup event listeners
function initApp() {
    connectBtn.addEventListener('click', toggleConnection);
    
    // Frequency tuning buttons
    freqDownBtn.addEventListener('click', () => adjustFrequency(-0.1));
    freqUpBtn.addEventListener('click', () => adjustFrequency(0.1));
    freqInput.addEventListener('change', () => {
        const val = parseFloat(freqInput.value);
        if (!isNaN(val)) {
            setFrequency(val * 1e6);
        }
    });

    // Preset frequency chips
    document.querySelectorAll('.quick-freqs .btn-chip').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const freqMhz = parseFloat(e.target.dataset.freq);
            freqInput.value = freqMhz.toFixed(1);
            setFrequency(freqMhz * 1e6);
        });
    });

    // Mode toggles
    document.querySelectorAll('input[name="sdrMode"]').forEach(input => {
        input.addEventListener('change', pushConfigToBackend);
    });

    // FFT Size
    fftSelect.addEventListener('change', pushConfigToBackend);

    // Dynamic resize handler for canvas aspect ratio
    window.addEventListener('resize', resizeCanvases);
    resizeCanvases();
}

function resizeCanvases() {
    const p1 = spectrumCanvas.parentElement;
    spectrumCanvas.width = p1.clientWidth;
    
    const p2 = waterfallCanvas.parentElement;
    waterfallCanvas.width = p2.clientWidth;
}

// WS Connection Handling
function connectWebSocket() {
    const host = backendUrlInput.value.trim();
    updateConnectionStatus('connecting');

    if (socket) {
        socket.close();
    }

    const wsUrl = `ws://${host}/ws`;
    console.log(`Connecting to WebSocket: ${wsUrl}`);
    
    socket = new WebSocket(wsUrl);

    socket.onopen = () => {
        console.log('WebSocket Connected');
        updateConnectionStatus('connected');
        // Instantly push browser config settings to sync the backend
        pushConfigToBackend();
    };

    socket.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);
            
            // Check for errors from backend
            if (data.error) {
                console.error(data.error);
                alert(data.error);
                return;
            }

            // Update stats
            currentCenterFreq = data.center_freq;
            currentSampleRate = data.sample_rate;
            currentModeVal.textContent = data.mode.toUpperCase();
            
            // Sync radio settings if they differ (e.g. from backend init)
            const mhz = (currentCenterFreq / 1e6);
            if (document.activeElement !== freqInput && Math.abs(parseFloat(freqInput.value) - mhz) > 0.01) {
                freqInput.value = mhz.toFixed(1);
            }

            // Sync mode selector radios
            const activeRadio = document.querySelector(`input[name="sdrMode"][value="${data.mode}"]`);
            if (activeRadio) activeRadio.checked = true;

            // Render spectrum and waterfall
            if (data.spectrum) {
                renderSpectrum(data.spectrum);
                renderWaterfall(data.spectrum);
                calculateFPS();
            }
        } catch (e) {
            console.error('Error parsing WS data:', e);
        }
    };

    socket.onclose = (event) => {
        console.log('WebSocket Closed:', event);
        updateConnectionStatus('disconnected');
    };

    socket.onerror = (error) => {
        console.error('WebSocket Error:', error);
        updateConnectionStatus('disconnected');
    };
}

function toggleConnection() {
    if (isConnected) {
        socket.close();
    } else {
        connectWebSocket();
    }
}

function updateConnectionStatus(status) {
    if (status === 'connected') {
        isConnected = true;
        statusDot.className = 'status-dot connected';
        statusText.textContent = 'Terhubung';
        connectBtn.textContent = 'Putuskan';
        connectBtn.className = 'btn btn-secondary';
    } else if (status === 'connecting') {
        isConnected = false;
        statusDot.className = 'status-dot disconnected';
        statusText.textContent = 'Menghubungkan...';
        connectBtn.textContent = 'Batal';
    } else {
        isConnected = false;
        statusDot.className = 'status-dot disconnected';
        statusText.textContent = 'Terputus';
        connectBtn.textContent = 'Hubungkan';
        connectBtn.className = 'btn btn-primary';
        currentModeVal.textContent = 'N/A';
    }
}

// Tuning frequency
function adjustFrequency(deltaMhz) {
    const val = parseFloat(freqInput.value) + deltaMhz;
    freqInput.value = val.toFixed(1);
    setFrequency(val * 1e6);
}

function setFrequency(freqHz) {
    currentCenterFreq = freqHz;
    if (socket && isConnected) {
        // Send fast update command via WS
        socket.send(JSON.stringify({ center_freq: currentCenterFreq }));
    }
}

// Send complete settings configuration via HTTP POST
async function pushConfigToBackend() {
    if (!isConnected) return;

    const host = backendUrlInput.value.trim();
    const mode = document.querySelector('input[name="sdrMode"]:checked').value;
    const fft_size = parseInt(fftSelect.value);

    const configPayload = {
        center_freq: currentCenterFreq,
        sample_rate: currentSampleRate,
        gain: "auto",
        fft_size: fft_size,
        mode: mode
    };

    // Avoid double posting same config
    if (JSON.stringify(configPayload) === JSON.stringify(lastConfigApplied)) {
        return;
    }

    try {
        const response = await fetch(`http://${host}/api/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(configPayload)
        });
        const resData = await response.json();
        
        if (resData.status === 'error') {
            alert(resData.message);
            // Revert mode option if hardware connection fails
            if (resData.config) {
                const radio = document.querySelector(`input[name="sdrMode"][value="${resData.config.mode}"]`);
                if (radio) radio.checked = true;
            }
        } else {
            lastConfigApplied = configPayload;
        }
    } catch (e) {
        console.error('Failed to post configuration update:', e);
    }
}

// Performance Stats
function calculateFPS() {
    frameCount++;
    const now = performance.now();
    const delta = now - lastFpsUpdate;
    if (delta >= 1000) {
        const fps = Math.round((frameCount * 1000) / delta);
        fpsVal.textContent = fps;
        frameCount = 0;
        lastFpsUpdate = now;
    }
}

// Rendering Spectrum (Frequency domain line graph)
function renderSpectrum(spectrum) {
    const w = spectrumCanvas.width;
    const h = spectrumCanvas.height;
    
    specCtx.clearRect(0, 0, w, h);
    
    // Draw Grid lines
    specCtx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    specCtx.lineWidth = 1;
    
    // Vertical grid lines (frequency markers)
    const numGrids = 6;
    specCtx.fillStyle = 'rgba(255, 255, 255, 0.3)';
    specCtx.font = '10px JetBrains Mono';
    
    const freqMin = currentCenterFreq - (currentSampleRate / 2);
    const freqMax = currentCenterFreq + (currentSampleRate / 2);
    
    for (let i = 0; i <= numGrids; i++) {
        const x = (i / numGrids) * w;
        specCtx.beginPath();
        specCtx.moveTo(x, 0);
        specCtx.lineTo(x, h);
        specCtx.stroke();
        
        // Calculate corresponding frequency
        const gridFreq = freqMin + (i / numGrids) * currentSampleRate;
        const label = (gridFreq / 1e6).toFixed(2) + " MHz";
        
        // Position texts
        if (i === 0) {
            specCtx.fillText(label, x + 5, h - 8);
        } else if (i === numGrids) {
            specCtx.fillText(label, x - 65, h - 8);
        } else {
            specCtx.fillText(label, x - 30, h - 8);
        }
    }
    
    // Horizontal dB level guides
    const numDbLines = 4;
    for (let i = 1; i < numDbLines; i++) {
        const y = (i / numDbLines) * h;
        specCtx.beginPath();
        specCtx.moveTo(0, y);
        specCtx.lineTo(w, y);
        specCtx.stroke();
    }

    // Spectrum Signal Line (normalized between visual limits e.g., -60 dB to 0 dB)
    specCtx.beginPath();
    specCtx.lineWidth = 2.0;
    
    // Create gradient for filling under the spectrum line
    const fillGradient = specCtx.createLinearGradient(0, 0, 0, h);
    fillGradient.addColorStop(0, 'rgba(0, 229, 255, 0.25)');
    fillGradient.addColorStop(1, 'rgba(0, 229, 255, 0.0)');
    
    const step = w / (spectrum.length - 1);
    
    // Limits
    const minDb = -75;
    const maxDb = -10;
    
    for (let i = 0; i < spectrum.length; i++) {
        const db = spectrum[i];
        
        // Scale db to canvas height
        let ratio = (db - minDb) / (maxDb - minDb);
        ratio = Math.max(0, Math.min(1.0, ratio)); // Clamp 0 to 1
        const y = h - (ratio * (h - 20)) - 10;
        
        const x = i * step;
        if (i === 0) {
            specCtx.moveTo(x, y);
        } else {
            specCtx.lineTo(x, y);
        }
    }
    
    // Paint Stroke
    specCtx.strokeStyle = 'var(--primary)';
    specCtx.stroke();
    
    // Paint Area Fill
    specCtx.lineTo(w, h);
    specCtx.lineTo(0, h);
    specCtx.closePath();
    specCtx.fillStyle = fillGradient;
    specCtx.fill();
}

// Rendering Waterfall Spectrogram (scrolling spectrogram)
function renderWaterfall(spectrum) {
    const w = waterfallCanvas.width;
    const h = waterfallCanvas.height;
    
    const speed = parseInt(waterfallSpeedInput.value);
    const theme = waterfallThemeSelect.value;
    const colorMap = COLOR_THEMES[theme] || COLOR_THEMES.rainbow;
    
    // 1. Shift existing waterfall down
    wfCtx.drawImage(waterfallCanvas, 0, 0, w, h - speed, 0, speed, w, h - speed);
    
    // 2. Generate a temporary canvas pixel bar for the new line
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = spectrum.length;
    tempCanvas.height = 1;
    const tempCtx = tempCanvas.getContext('2d');
    const imgData = tempCtx.createImageData(spectrum.length, 1);
    
    const minDb = -75;
    const maxDb = -10;

    for (let i = 0; i < spectrum.length; i++) {
        const db = spectrum[i];
        let ratio = (db - minDb) / (maxDb - minDb);
        ratio = Math.max(0, Math.min(1.0, ratio)); // Clamp 0 to 1
        
        // Map ratio to color string "rgb(r, g, b)"
        const rgbStr = colorMap(ratio);
        
        // Parse rgb values
        const rgbVals = rgbStr.match(/\d+/g);
        const idx = i * 4;
        imgData.data[idx] = parseInt(rgbVals[0]);     // R
        imgData.data[idx + 1] = parseInt(rgbVals[1]); // G
        imgData.data[idx + 2] = parseInt(rgbVals[2]); // B
        imgData.data[idx + 3] = 255;                  // Alpha (Opaque)
    }
    
    tempCtx.putImageData(imgData, 0, 0);
    
    // 3. Draw the stretched new line on top (y = 0) of main waterfall
    wfCtx.drawImage(tempCanvas, 0, 0, spectrum.length, 1, 0, 0, w, speed);
}
