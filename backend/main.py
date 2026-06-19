import asyncio
import json
import logging
import math
import random
import numpy as np
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("rtl-sdr-backend")

app = FastAPI(title="RTL-SDR Web Backend")

# Allow CORS for local development and Vercel deployment
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global State
class SDRConfig(BaseModel):
    center_freq: float = 100.0e6  # Hz (default 100 MHz FM)
    sample_rate: float = 2.048e6  # Hz
    gain: str = "auto"
    fft_size: int = 512
    mode: str = "simulation"       # "simulation" or "hardware"

config = SDRConfig()
sdr = None

def init_hardware_sdr():
    global sdr
    try:
        from rtlsdr import RtlSdr
        if sdr is not None:
            try:
                sdr.close()
            except Exception:
                pass
        sdr = RtlSdr()
        sdr.sample_rate = config.sample_rate
        sdr.center_freq = config.center_freq
        sdr.gain = config.gain
        logger.info("Hardware RTL-SDR initialized successfully.")
        return True
    except Exception as e:
        logger.error(f"Failed to initialize Hardware RTL-SDR: {e}")
        sdr = None
        return False

def generate_mock_spectrum(center_freq, sample_rate, fft_size):
    """
    Generates a realistic simulated RF spectrum.
    Creates a noise floor and some simulated radio station peaks.
    Peaks will shift position based on the center frequency.
    """
    # Base noise floor around -50dB to -60dB
    noise = np.random.normal(-55, 3, fft_size)
    
    # Frequency range represented by the current FFT window
    freq_min = center_freq - (sample_rate / 2)
    freq_max = center_freq + (sample_rate / 2)
    freqs = np.linspace(freq_min, freq_max, fft_size)
    
    # Define simulated signal peaks (frequency in Hz, power in dB, width in Hz)
    # E.g., FM stations at 98.8 MHz, 100.2 MHz, 101.5 MHz, 105.0 MHz
    simulated_stations = [
        {"freq": 98.8e6, "power": 35, "width": 150e3},
        {"freq": 100.2e6, "power": 45, "width": 200e3},
        {"freq": 101.5e6, "power": 25, "width": 100e3},
        {"freq": 104.2e6, "power": 40, "width": 180e3},
        # A tiny narrowband signal (e.g. walkie-talkie / telemetry)
        {"freq": 99.5e6, "power": 15, "width": 15e3},
    ]
    
    # Add peaks to the spectrum if they fall within the current view
    for station in simulated_stations:
        f = station["freq"]
        p = station["power"]
        w = station["width"]
        
        # Calculate distance to station center
        dist = np.abs(freqs - f)
        
        # Gaussian peak shape
        peak = p * np.exp(-0.5 * (dist / (w / 2)) ** 2)
        noise += peak

    # Add a bit of periodic drift/fluctuation to make it look alive
    drift = 2 * math.sin(asyncio.get_event_loop().time() * 2)
    noise += drift
    
    return noise.tolist()

@app.get("/api/config")
async def get_config():
    return config

@app.post("/api/config")
async def update_config(new_config: SDRConfig):
    global config, sdr
    logger.info(f"Updating configuration: {new_config}")
    
    # Check if mode switched to hardware or settings changed in hardware mode
    if new_config.mode == "hardware":
        config = new_config
        success = init_hardware_sdr()
        if not success:
            config.mode = "simulation"
            return {"status": "error", "message": "Failed to open RTL-SDR hardware. Reverting to simulation.", "config": config}
    else:
        # Switch back to simulation
        config = new_config
        if sdr is not None:
            try:
                sdr.close()
            except Exception:
                pass
            sdr = None
            logger.info("Closed Hardware RTL-SDR connection.")
            
    # Apply settings to hardware if initialized
    if config.mode == "hardware" and sdr is not None:
        try:
            sdr.sample_rate = config.sample_rate
            sdr.center_freq = config.center_freq
            sdr.gain = config.gain
        except Exception as e:
            logger.error(f"Error applying hardware settings: {e}")
            config.mode = "simulation"
            sdr = None
            return {"status": "error", "message": f"Hardware error: {e}. Reverting to simulation.", "config": config}
            
    return {"status": "success", "config": config}

@app.websocket("/ws")
async def websocket_stream(websocket: WebSocket):
    await websocket.accept()
    logger.info("WebSocket connection established.")
    
    try:
        while True:
            # Handle incoming config adjustments if any sent from client via WS
            try:
                # Non-blocking check for messages from the client
                data = await asyncio.wait_for(websocket.receive_text(), timeout=0.001)
                msg = json.loads(data)
                # If they sent a control message, update config
                if "center_freq" in msg:
                    config.center_freq = float(msg["center_freq"])
                    if config.mode == "hardware" and sdr is not None:
                        sdr.center_freq = config.center_freq
                logger.info(f"Updated center frequency via WS: {config.center_freq}")
            except asyncio.TimeoutError:
                pass # No message from client, continue streaming
            except Exception as e:
                logger.error(f"Error receiving WS control: {e}")

            # Generate or capture spectrum data
            if config.mode == "hardware" and sdr is not None:
                try:
                    # Read samples from RTL-SDR
                    samples = sdr.read_samples(config.fft_size * 2)
                    # Perform FFT
                    fft_data = np.fft.fft(samples)
                    fft_shifted = np.fft.fftshift(fft_data)
                    # Calculate power spectral density in dB
                    psd = 10 * np.log10(np.abs(fft_shifted)**2 + 1e-10)
                    # Normalize / scale to look clean on UI
                    psd_list = (psd - 10).tolist()
                except Exception as e:
                    logger.error(f"Error reading hardware samples: {e}. Falling back to simulation.")
                    config.mode = "simulation"
                    psd_list = generate_mock_spectrum(config.center_freq, config.sample_rate, config.fft_size)
            else:
                # Simulation Mode
                psd_list = generate_mock_spectrum(config.center_freq, config.sample_rate, config.fft_size)

            # Send data to client
            payload = {
                "center_freq": config.center_freq,
                "sample_rate": config.sample_rate,
                "mode": config.mode,
                "spectrum": psd_list
            }
            await websocket.send_text(json.dumps(payload))
            
            # Streaming rate limit (approx. 25-30 frames per second)
            await asyncio.sleep(0.04)
            
    except WebSocketDisconnect:
        logger.info("WebSocket connection closed by client.")
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
    finally:
        # Do not close global hardware connection here, keep it for next connection
        pass

if __name__ == "__main__":
    import uvicorn
    # Run locally on port 8000
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
