const sourceView = document.getElementById('source-view');
const recordView = document.getElementById('record-view');
const savingView = document.getElementById('saving-view');
const sourceList = document.getElementById('source-list');
const refreshBtn = document.getElementById('refresh-btn');
const preview = document.getElementById('preview');
const recordingIndicator = document.getElementById('recording-indicator');
const timerDisplay = document.getElementById('timer');
const startBtn = document.getElementById('start-btn');
const pauseBtn = document.getElementById('pause-btn');
const resumeBtn = document.getElementById('resume-btn');
const stopBtn = document.getElementById('stop-btn');
const backBtn = document.getElementById('back-btn');

let mediaRecorder = null;
let recordedChunks = [];
let mediaStream = null;
let micStream = null;
let audioContext = null;
let timerInterval = null;
let elapsedSeconds = 0;
let isPaused = false;

// Views

function showView(view) {
  [sourceView, recordView, savingView].forEach((v) => v.classList.remove('active'));
  view.classList.add('active');
}

// Source Loading

async function loadSources() {
  sourceList.innerHTML = '<p style="color:#71717a;text-align:center;padding:40px 0">Loading sources...</p>';

  const sources = await window.electronAPI.getSources();

  sourceList.innerHTML = '';
  sources.forEach((source) => {
    const item = document.createElement('div');
    item.className = 'source-item';
    item.innerHTML = `
      <img src="${source.thumbnail}" alt="${source.name}">
      <span class="source-name">${source.name}</span>
    `;
    item.addEventListener('click', () => selectSource(source));
    sourceList.appendChild(item);
  });
}

async function selectSource(source) {
  try {
    // Capture desktop video + system audio
    const desktopStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: source.id,
        },
      },
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: source.id,
          maxFrameRate: 30,
        },
      },
    });

    // Capture microphone audio
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (micErr) {
      console.warn('Microphone not available, recording system audio only:', micErr);
      micStream = null;
    }

    // Mix system audio + mic audio using Web Audio API
    if (micStream) {
      audioContext = new AudioContext();
      const dest = audioContext.createMediaStreamDestination();

      // Add system audio tracks to the mix
      const desktopAudioTracks = desktopStream.getAudioTracks();
      if (desktopAudioTracks.length > 0) {
        const desktopSource = audioContext.createMediaStreamSource(
          new MediaStream(desktopAudioTracks)
        );
        desktopSource.connect(dest);
      }

      // Add mic audio to the mix
      const micSource = audioContext.createMediaStreamSource(micStream);
      micSource.connect(dest);

      // Build the final stream: desktop video + mixed audio
      mediaStream = new MediaStream([
        ...desktopStream.getVideoTracks(),
        ...dest.stream.getAudioTracks(),
      ]);
    } else {
      mediaStream = desktopStream;
    }

    preview.srcObject = mediaStream;

    showView(recordView);
    resetControls();
  } catch (err) {
    console.error('Failed to get media stream:', err);
    alert('Failed to capture source. System audio capture requires selecting an entire screen (not a window) on some systems.\n\nError: ' + err.message);
  }
}

// Recording Controls

function resetControls() {
  startBtn.classList.remove('hidden');
  pauseBtn.classList.add('hidden');
  resumeBtn.classList.add('hidden');
  stopBtn.classList.add('hidden');
  backBtn.classList.remove('hidden');
  recordingIndicator.classList.add('hidden');
  resetTimer();
}

startBtn.addEventListener('click', startRecording);
pauseBtn.addEventListener('click', pauseRecording);
resumeBtn.addEventListener('click', resumeRecording);
stopBtn.addEventListener('click', stopRecording);
backBtn.addEventListener('click', goBack);
refreshBtn.addEventListener('click', loadSources);

function startRecording() {
  recordedChunks = [];
  isPaused = false;

  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
    ? 'video/webm;codecs=vp9,opus'
    : 'video/webm;codecs=vp8,opus';

  mediaRecorder = new MediaRecorder(mediaStream, { mimeType });

  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size > 0) recordedChunks.push(e.data);
  };

  mediaRecorder.onstop = handleRecordingStop;

  mediaRecorder.start(1000);

  startBtn.classList.add('hidden');
  backBtn.classList.add('hidden');
  pauseBtn.classList.remove('hidden');
  stopBtn.classList.remove('hidden');
  recordingIndicator.classList.remove('hidden');
  startTimer();

  window.electronAPI.setRecordingStatus(true);
}

function pauseRecording() {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.pause();
    isPaused = true;
    pauseBtn.classList.add('hidden');
    resumeBtn.classList.remove('hidden');
    clearInterval(timerInterval);
    recordingIndicator.classList.add('hidden');
  }
}

function resumeRecording() {
  if (mediaRecorder && mediaRecorder.state === 'paused') {
    mediaRecorder.resume();
    isPaused = false;
    resumeBtn.classList.add('hidden');
    pauseBtn.classList.remove('hidden');
    startTimer();
    recordingIndicator.classList.remove('hidden');
  }
}

function stopRecording() {
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
  }
}

async function handleRecordingStop() {
  clearInterval(timerInterval);
  window.electronAPI.setRecordingStatus(false);
  showView(savingView);

  const blob = new Blob(recordedChunks, { type: mediaRecorder.mimeType });
  const arrayBuffer = await blob.arrayBuffer();

  const result = await window.electronAPI.saveRecording(arrayBuffer);

  if (result.saved) {
    alert('Recording saved to:\n' + result.filePath);
  }

  showView(recordView);
  resetControls();
}

function goBack() {
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  if (audioContext) {
    audioContext.close();
    audioContext = null;
  }
  preview.srcObject = null;
  showView(sourceView);
  loadSources();
}

// Timer

function startTimer() {
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    elapsedSeconds++;
    updateTimerDisplay();
  }, 1000);
}

function resetTimer() {
  clearInterval(timerInterval);
  elapsedSeconds = 0;
  updateTimerDisplay();
}

function updateTimerDisplay() {
  const hrs = String(Math.floor(elapsedSeconds / 3600)).padStart(2, '0');
  const mins = String(Math.floor((elapsedSeconds % 3600) / 60)).padStart(2, '0');
  const secs = String(elapsedSeconds % 60).padStart(2, '0');
  timerDisplay.textContent = `${hrs}:${mins}:${secs}`;
}

// Tray stop command
window.electronAPI.onStopFromTray(() => {
  stopRecording();
});

// Initialize
loadSources();
