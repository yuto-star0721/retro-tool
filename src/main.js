const MP4_MUXER_CDN = "https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/build/mp4-muxer.mjs";

const PRESETS = {
  vhs: {
    scale: 0.5,
    fps: 24,
    noise: 24,
    scanlines: 0.28,
    chroma: 3,
    tracking: 0.45,
    vignette: 0.45,
    flicker: 0.05,
    scratch: 0.1,
    saturate: 0.78,
    contrast: 1.15,
    sepia: 0.15,
    brightness: 0.98,
    showDate: true,
    dateText: "1998.08.15  SP",
    retroAudio: true,
    audioMuffle: 55
  },
  film8: {
    scale: 0.55,
    fps: 16,
    noise: 30,
    scanlines: 0.04,
    chroma: 1,
    tracking: 0.0,
    vignette: 0.75,
    flicker: 0.16,
    scratch: 0.75,
    saturate: 0.65,
    contrast: 1.25,
    sepia: 0.55,
    brightness: 0.95,
    showDate: false,
    dateText: "1979.05.03",
    retroAudio: true,
    audioMuffle: 75
  },
  keitai: {
    scale: 0.22,
    fps: 12,
    noise: 16,
    scanlines: 0.06,
    chroma: 1,
    tracking: 0.0,
    vignette: 0.25,
    flicker: 0.02,
    scratch: 0.0,
    saturate: 0.85,
    contrast: 1.25,
    sepia: 0.08,
    brightness: 1.0,
    showDate: true,
    dateText: "2004/07/22 14:35",
    retroAudio: true,
    audioMuffle: 65
  },
  mono: {
    scale: 0.6,
    fps: 18,
    noise: 38,
    scanlines: 0.18,
    chroma: 0,
    tracking: 0.05,
    vignette: 0.8,
    flicker: 0.18,
    scratch: 0.6,
    saturate: 0.0,
    contrast: 1.4,
    sepia: 0.12,
    brightness: 0.95,
    showDate: false,
    dateText: "1964.10.10",
    retroAudio: true,
    audioMuffle: 85
  }
};

const VERTEX_SHADER_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_tex;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_scale;
uniform float u_noise;
uniform float u_scanlines;
uniform float u_chroma;
uniform float u_tracking;
uniform float u_vignette;
uniform float u_flicker;
uniform float u_scratch;
uniform float u_saturate;
uniform float u_contrast;
uniform float u_sepia;
uniform float u_brightness;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

void main() {
  vec2 uv = v_uv;

  // VHS horizontal jitter & tracking tear band
  float jitterProb = hash11(floor(u_time * 24.0) * 1.37);
  if (u_tracking > 0.0 && jitterProb < u_tracking * 0.25) {
    float jx = (hash11(floor(u_time * 48.0) + 7.1) - 0.5) * (4.0 / u_resolution.x);
    uv.x += jx;
  }

  float bandY = hash11(floor(u_time * 12.0) * 3.17);
  float bandH = 0.015 + hash11(floor(u_time * 12.0) * 9.41) * 0.055;
  float bandActive = step(hash11(floor(u_time * 12.0) * 5.73), u_tracking * 0.45);
  float inBand = bandActive * step(bandY, uv.y) * step(uv.y, bandY + bandH);
  float bandOffset = (hash11(floor(u_time * 24.0) + uv.y * 50.0) - 0.5) * 0.045 * u_tracking;
  uv.x += inBand * bandOffset;

  // Low-res pixelation via scale
  vec2 pixelGrid = max(vec2(64.0, 36.0), floor(u_resolution * u_scale));
  vec2 sampleUv = (floor(clamp(uv, 0.0, 1.0) * pixelGrid) + 0.5) / pixelGrid;

  // RGB chromatic shift
  float shiftX = (u_chroma / u_resolution.x);
  vec2 rUv = clamp(sampleUv + vec2(shiftX, 0.0), 0.0, 1.0);
  vec2 bUv = clamp(sampleUv - vec2(shiftX, 0.0), 0.0, 1.0);

  vec3 col;
  col.r = texture(u_tex, rUv).r;
  col.g = texture(u_tex, sampleUv).g;
  col.b = texture(u_tex, bUv).b;

  // Brightness & Contrast
  col *= u_brightness;
  col = (col - 0.5) * u_contrast + 0.5;

  // Saturation
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, u_saturate);

  // Sepia
  vec3 sep = vec3(
    dot(col, vec3(0.393, 0.769, 0.189)),
    dot(col, vec3(0.349, 0.686, 0.168)),
    dot(col, vec3(0.272, 0.534, 0.131))
  );
  col = mix(col, sep, u_sepia);

  // VHS band white flash
  if (inBand > 0.5) {
    float lineNoise = hash12(vec2(floor(uv.x * u_resolution.x * 0.5), floor(uv.y * u_resolution.y + u_time * 120.0)));
    col += vec3(0.12 * u_tracking * lineNoise);
  }

  // Film grain noise
  if (u_noise > 0.0) {
    float n = (hash12(gl_FragCoord.xy + vec2(fract(u_time * 31.7) * 512.0, fract(u_time * 17.3) * 512.0)) - 0.5);
    col += vec3(n * (u_noise / 255.0) * 1.35);
  }

  // Scanlines
  if (u_scanlines > 0.0) {
    float stepPx = u_resolution.y > 600.0 ? 4.0 : 3.0;
    float scan = step(mod(uv.y * u_resolution.y, stepPx), 1.0);
    col *= (1.0 - scan * u_scanlines);
  }

  // Vertical film scratches & dust
  if (u_scratch > 0.0) {
    float frameSeed = floor(u_time * 10.0);
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float isScratchActive = step(0.55 - u_scratch * 0.3, hash11(frameSeed * 3.1 + fi * 11.7));
      float sx = hash11(frameSeed * 7.3 + fi * 19.3);
      float dist = abs(uv.x - sx) * u_resolution.x;
      float line = isScratchActive * smoothstep(1.6, 0.2, dist);
      col = mix(col, vec3(1.0, 0.98, 0.92), line * 0.55 * u_scratch);
    }
    float dust = hash12(floor(uv * vec2(180.0, 120.0)) + vec2(frameSeed * 5.0));
    if (dust > 0.9985 - u_scratch * 0.0012) {
      col = mix(col, vec3(1.0, 0.97, 0.88), 0.65 * u_scratch);
    }
  }

  // Flicker
  if (u_flicker > 0.0) {
    float fl = (hash11(floor(u_time * 24.0) * 13.7) - 0.5) * u_flicker * 1.8;
    col += vec3(fl);
  }

  // Vignette
  if (u_vignette > 0.0) {
    vec2 centered = uv - 0.5;
    float d = length(centered) * 1.4142;
    float vig = smoothstep(0.4, 1.05, d);
    col *= (1.0 - vig * u_vignette);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const $ = (id) => document.getElementById(id);

// Inject audio muffle control dynamically if not present in index.html
function ensureAudioMuffleControl() {
  if ($("audioMuffle")) return;
  const retroAudioCheckbox = $("retroAudio");
  const anchor = retroAudioCheckbox ? retroAudioCheckbox.closest(".check-row") : null;
  if (!anchor || !anchor.parentNode) return;

  const row = document.createElement("div");
  row.className = "control-row";
  row.id = "audioMuffleRow";
  row.innerHTML = `
    <div class="control-label">
      <span>音声のこもり具合</span>
      <span id="valAudioMuffle" class="val">55%</span>
    </div>
    <input id="audioMuffle" type="range" min="0" max="100" step="1" value="55" />
  `;
  anchor.parentNode.insertBefore(row, anchor.nextSibling);
}

ensureAudioMuffleControl();

const badgeWebGL = $("badgeWebGL");
const badgeWebCodecs = $("badgeWebCodecs");
const badgeAudioEnc = $("badgeAudioEnc");

const dropZone = $("dropZone");
const fileInput = $("fileInput");
const video = $("sourceVideo");
const previewCanvas = $("previewCanvas");
const previewCtx = previewCanvas.getContext("2d", { alpha: false });
const emptyHint = $("emptyHint");
const recBadge = $("recBadge");

const playBtn = $("playBtn");
const pauseBtn = $("pauseBtn");
const restartBtn = $("restartBtn");
const loopToggle = $("loopToggle");
const exportBtn = $("exportBtn");
const stopExportBtn = $("stopExportBtn");
const seekBar = $("seekBar");
const timeCurrent = $("timeCurrent");
const timeTotal = $("timeTotal");
const statusText = $("statusText");

const progressPanel = $("progressPanel");
const progressPhase = $("progressPhase");
const progressPercent = $("progressPercent");
const progressBarFill = $("progressBarFill");
const metricFrames = $("metricFrames");
const metricSpeed = $("metricSpeed");
const metricElapsed = $("metricElapsed");
const metricEta = $("metricEta");

const controlIds = [
  "scale", "fps", "noise", "scanlines", "chroma", "tracking",
  "vignette", "flicker", "scratch", "saturate", "contrast",
  "sepia", "brightness"
];

// Offscreen GPU renderer canvas + 2D fallback work canvas
const glCanvas = document.createElement("canvas");
const fallbackWorkCanvas = document.createElement("canvas");
const fallbackWorkCtx = fallbackWorkCanvas.getContext("2d", { willReadFrequently: true, alpha: false });

let glState = null;
let hasWebGL2 = false;
let hasWebCodecs = false;
let hasAacEncoder = false;
let mp4MuxerModule = null;

let currentFile = null;
let currentFileName = "video";
let objectUrl = null;
let rafId = null;
let lastDrawTime = 0;

let isExporting = false;
let abortExport = false;

// Web Audio preview state
let audioCtx = null;
let mediaSource = null;
let bypassGain = null;
let retroHighpass = null;
let retroLowpass = null;
let retroGain = null;
let hissSource = null;
let hissGain = null;

function setBadge(el, text, kind = "") {
  el.textContent = text;
  el.className = "badge" + (kind ? ` ${kind}` : "");
}

function setStatus(msg, cls = "") {
  statusText.textContent = msg;
  statusText.className = "status" + (cls ? ` ${cls}` : "");
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function computeRetroAudioParams(mufflePercent) {
  const m = Math.max(0, Math.min(1, mufflePercent / 100));
  // Exponential frequency mapping feels natural for human hearing
  const lowpassHz = Math.round(18000 * Math.pow(650 / 18000, m));
  const highpassHz = Math.round(40 + m * 340);
  const gain = 1.0 + m * 0.25;
  const hissLevel = 0.002 + m * 0.018;
  return { muffle: m, lowpassHz, highpassHz, gain, hissLevel };
}

function getSettings() {
  const muffleEl = $("audioMuffle");
  return {
    scale: parseFloat($("scale").value),
    fps: parseInt($("fps").value, 10),
    noise: parseInt($("noise").value, 10),
    scanlines: parseFloat($("scanlines").value),
    chroma: parseInt($("chroma").value, 10),
    tracking: parseFloat($("tracking").value),
    vignette: parseFloat($("vignette").value),
    flicker: parseFloat($("flicker").value),
    scratch: parseFloat($("scratch").value),
    saturate: parseFloat($("saturate").value),
    contrast: parseFloat($("contrast").value),
    sepia: parseFloat($("sepia").value),
    brightness: parseFloat($("brightness").value),
    showDate: $("showDate").checked,
    dateText: $("dateText").value,
    includeAudio: $("includeAudio").checked,
    retroAudio: $("retroAudio").checked,
    audioMuffle: muffleEl ? parseInt(muffleEl.value, 10) : 55,
    exportBitrate: parseInt($("exportBitrate").value, 10),
    hwAccelMode: $("hwAccelMode").value,
    queueLimit: parseInt($("queueLimit").value, 10)
  };
}

function updateAudioMuffleUIState() {
  const muffleEl = $("audioMuffle");
  const muffleRow = $("audioMuffleRow");
  if (!muffleEl) return;
  const enabled = $("includeAudio").checked && $("retroAudio").checked;
  muffleEl.disabled = !enabled;
  if (muffleRow) {
    muffleRow.style.opacity = enabled ? "1" : "0.45";
  }
}

function updateValueLabels() {
  $("valScale").textContent = `${Math.round(parseFloat($("scale").value) * 100)}%`;
  $("valFps").textContent = `${$("fps").value} fps`;
  $("valNoise").textContent = $("noise").value;
  $("valScanlines").textContent = `${Math.round(parseFloat($("scanlines").value) * 100)}%`;
  $("valChroma").textContent = `${$("chroma").value} px`;
  $("valTracking").textContent = `${Math.round(parseFloat($("tracking").value) * 100)}%`;
  $("valVignette").textContent = `${Math.round(parseFloat($("vignette").value) * 100)}%`;
  $("valFlicker").textContent = `${Math.round(parseFloat($("flicker").value) * 100)}%`;
  $("valScratch").textContent = `${Math.round(parseFloat($("scratch").value) * 100)}%`;
  $("valSaturate").textContent = `${Math.round(parseFloat($("saturate").value) * 100)}%`;
  $("valContrast").textContent = `${Math.round(parseFloat($("contrast").value) * 100)}%`;
  $("valSepia").textContent = `${Math.round(parseFloat($("sepia").value) * 100)}%`;
  $("valBrightness").textContent = `${Math.round(parseFloat($("brightness").value) * 100)}%`;
  $("valQueueLimit").textContent = $("queueLimit").value;

  const valAudioMuffle = $("valAudioMuffle");
  const audioMuffle = $("audioMuffle");
  if (valAudioMuffle && audioMuffle) {
    const p = computeRetroAudioParams(parseInt(audioMuffle.value, 10));
    valAudioMuffle.textContent = `${audioMuffle.value}% (${p.lowpassHz} Hz)`;
  }
  updateAudioMuffleUIState();
}

function applyPreset(name) {
  const p = PRESETS[name];
  if (!p) return;
  for (const [key, val] of Object.entries(p)) {
    const el = $(key);
    if (!el) continue;
    if (el.type === "checkbox") {
      el.checked = Boolean(val);
    } else {
      el.value = val;
    }
  }
  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.preset === name);
  });
  updateValueLabels();
  updateAudioRouting();
  if (video.readyState >= 2) {
    renderFrame(video.currentTime || 0);
  }
}

function compileShader(gl, type, src) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`シェーダーコンパイル失敗: ${log}`);
  }
  return shader;
}

function initWebGL2() {
  try {
    const gl = glCanvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance"
    });
    if (!gl) return null;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`シェーダーリンク失敗: ${gl.getProgramInfoLog(program)}`);
    }

    const posBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const uniformNames = [
      "u_tex", "u_resolution", "u_time", "u_scale", "u_noise",
      "u_scanlines", "u_chroma", "u_tracking", "u_vignette",
      "u_flicker", "u_scratch", "u_saturate", "u_contrast",
      "u_sepia", "u_brightness"
    ];
    const uniforms = {};
    for (const name of uniformNames) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }

    return { gl, program, texture, uniforms };
  } catch (err) {
    console.warn("WebGL2初期化フォールバック:", err);
    return null;
  }
}

async function detectCapabilities() {
  glState = initWebGL2();
  hasWebGL2 = Boolean(glState);
  setBadge(
    badgeWebGL,
    hasWebGL2 ? "WebGL2: 対応 (GPU)" : "WebGL2: 非対応 (CPU)",
    hasWebGL2 ? "ok" : "warn"
  );

  hasWebCodecs = typeof window.VideoEncoder === "function" && typeof window.VideoFrame === "function";
  setBadge(
    badgeWebCodecs,
    hasWebCodecs ? "WebCodecs: 対応" : "WebCodecs: 非対応",
    hasWebCodecs ? "ok" : "warn"
  );

  if (typeof window.AudioEncoder === "function") {
    try {
      const support = await AudioEncoder.isConfigSupported({
        codec: "mp4a.40.2",
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 128000
      });
      hasAacEncoder = Boolean(support.supported);
    } catch {
      hasAacEncoder = false;
    }
  } else {
    hasAacEncoder = false;
  }

  setBadge(
    badgeAudioEnc,
    hasAacEncoder ? "AAC音声: 対応" : "AAC音声: 非対応",
    hasAacEncoder ? "ok" : "warn"
  );
}

function drawDateStamp(ctx, width, height, settings) {
  if (!settings.showDate || !settings.dateText.trim()) return;
  const fontSize = Math.max(14, Math.round(height * 0.048));
  ctx.save();
  ctx.font = `700 ${fontSize}px "Courier New", Consolas, monospace`;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
  ctx.shadowBlur = 4;
  ctx.fillStyle = "#ff9d2e";
  ctx.fillText(settings.dateText, width - fontSize * 0.8, height - fontSize * 0.65);
  ctx.restore();
}

function renderWithFallback2D(timeSec, settings) {
  const targetW = previewCanvas.width;
  const targetH = previewCanvas.height;
  const workW = Math.max(64, Math.min(640, Math.round(targetW * settings.scale)));
  const workH = Math.max(36, Math.round(workW * (targetH / targetW)));

  if (fallbackWorkCanvas.width !== workW || fallbackWorkCanvas.height !== workH) {
    fallbackWorkCanvas.width = workW;
    fallbackWorkCanvas.height = workH;
  }

  fallbackWorkCtx.save();
  fallbackWorkCtx.filter = `brightness(${settings.brightness}) contrast(${settings.contrast}) saturate(${settings.saturate}) sepia(${settings.sepia})`;
  fallbackWorkCtx.drawImage(video, 0, 0, workW, workH);
  fallbackWorkCtx.restore();

  if (settings.chroma > 0 || settings.noise > 0) {
    const img = fallbackWorkCtx.getImageData(0, 0, workW, workH);
    const data = img.data;
    const shift = Math.min(Math.round(settings.chroma * settings.scale), Math.floor(workW / 4));
    const copy = shift > 0 ? new Uint8ClampedArray(data) : null;

    for (let y = 0; y < workH; y++) {
      const row = y * workW * 4;
      for (let x = 0; x < workW; x++) {
        const idx = row + x * 4;
        if (copy && shift > 0) {
          const rx = Math.min(workW - 1, x + shift);
          const bx = Math.max(0, x - shift);
          data[idx] = copy[row + rx * 4];
          data[idx + 2] = copy[row + bx * 4 + 2];
        }
        if (settings.noise > 0) {
          const seed = Math.sin(idx * 12.9898 + timeSec * 78.233) * 43758.5453;
          const n = (seed - Math.floor(seed) - 0.5) * settings.noise;
          data[idx] += n;
          data[idx + 1] += n;
          data[idx + 2] += n;
        }
      }
    }
    fallbackWorkCtx.putImageData(img, 0, 0);
  }

  previewCtx.save();
  previewCtx.imageSmoothingEnabled = settings.scale > 0.35;
  previewCtx.drawImage(fallbackWorkCanvas, 0, 0, targetW, targetH);

  if (settings.scanlines > 0) {
    previewCtx.fillStyle = `rgba(0, 0, 0, ${settings.scanlines})`;
    const step = targetH > 600 ? 4 : 3;
    for (let y = 0; y < targetH; y += step) {
      previewCtx.fillRect(0, y, targetW, 1);
    }
  }

  if (settings.vignette > 0) {
    const grad = previewCtx.createRadialGradient(
      targetW / 2, targetH / 2, Math.min(targetW, targetH) * 0.28,
      targetW / 2, targetH / 2, Math.max(targetW, targetH) * 0.72
    );
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${settings.vignette})`);
    previewCtx.fillStyle = grad;
    previewCtx.fillRect(0, 0, targetW, targetH);
  }
  previewCtx.restore();
}

function renderFrame(timeSec = video.currentTime || 0) {
  if (video.readyState < 2) return;
  const s = getSettings();
  const w = previewCanvas.width;
  const h = previewCanvas.height;

  if (glState) {
    if (glCanvas.width !== w || glCanvas.height !== h) {
      glCanvas.width = w;
      glCanvas.height = h;
    }
    const { gl, program, texture, uniforms } = glState;
    gl.viewport(0, 0, w, h);
    gl.useProgram(program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);

    gl.uniform1i(uniforms.u_tex, 0);
    gl.uniform2f(uniforms.u_resolution, w, h);
    gl.uniform1f(uniforms.u_time, timeSec);
    gl.uniform1f(uniforms.u_scale, s.scale);
    gl.uniform1f(uniforms.u_noise, s.noise);
    gl.uniform1f(uniforms.u_scanlines, s.scanlines);
    gl.uniform1f(uniforms.u_chroma, s.chroma);
    gl.uniform1f(uniforms.u_tracking, s.tracking);
    gl.uniform1f(uniforms.u_vignette, s.vignette);
    gl.uniform1f(uniforms.u_flicker, s.flicker);
    gl.uniform1f(uniforms.u_scratch, s.scratch);
    gl.uniform1f(uniforms.u_saturate, s.saturate);
    gl.uniform1f(uniforms.u_contrast, s.contrast);
    gl.uniform1f(uniforms.u_sepia, s.sepia);
    gl.uniform1f(uniforms.u_brightness, s.brightness);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    previewCtx.drawImage(glCanvas, 0, 0, w, h);
  } else {
    renderWithFallback2D(timeSec, s);
  }

  drawDateStamp(previewCtx, w, h, s);
}

function tick(now) {
  if (isExporting) {
    rafId = null;
    return;
  }
  const s = getSettings();
  const interval = 1000 / Math.max(1, s.fps);
  if (now - lastDrawTime >= interval) {
    renderFrame(video.currentTime || 0);
    lastDrawTime = now;
  }
  if (!video.paused && !video.ended) {
    rafId = requestAnimationFrame(tick);
  } else {
    rafId = null;
  }
}

function startLoop() {
  if (rafId !== null || isExporting) return;
  rafId = requestAnimationFrame(tick);
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function setupAudioGraph() {
  if (audioCtx) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;

  audioCtx = new AudioContextClass();
  mediaSource = audioCtx.createMediaElementSource(video);

  bypassGain = audioCtx.createGain();

  const initialParams = computeRetroAudioParams(getSettings().audioMuffle);

  retroHighpass = audioCtx.createBiquadFilter();
  retroHighpass.type = "highpass";
  retroHighpass.frequency.value = initialParams.highpassHz;
  retroHighpass.Q.value = 0.7;

  retroLowpass = audioCtx.createBiquadFilter();
  retroLowpass.type = "lowpass";
  retroLowpass.frequency.value = initialParams.lowpassHz;
  retroLowpass.Q.value = 0.8;

  retroGain = audioCtx.createGain();

  const bufferSize = audioCtx.sampleRate * 2;
  const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }

  hissSource = audioCtx.createBufferSource();
  hissSource.buffer = noiseBuffer;
  hissSource.loop = true;

  const hissFilter = audioCtx.createBiquadFilter();
  hissFilter.type = "highpass";
  hissFilter.frequency.value = 1800;

  hissGain = audioCtx.createGain();
  hissGain.gain.value = 0;

  mediaSource.connect(bypassGain);
  bypassGain.connect(audioCtx.destination);

  mediaSource.connect(retroHighpass);
  retroHighpass.connect(retroLowpass);
  retroLowpass.connect(retroGain);
  retroGain.connect(audioCtx.destination);

  hissSource.connect(hissFilter);
  hissFilter.connect(hissGain);
  hissGain.connect(audioCtx.destination);
  hissSource.start();

  updateAudioRouting();
}

function updateAudioRouting() {
  updateAudioMuffleUIState();
  if (!audioCtx) return;
  const s = getSettings();
  const now = audioCtx.currentTime;
  const isPlaying = !video.paused && !video.ended && !isExporting;
  const params = computeRetroAudioParams(s.audioMuffle);

  retroHighpass.frequency.setTargetAtTime(params.highpassHz, now, 0.03);
  retroLowpass.frequency.setTargetAtTime(params.lowpassHz, now, 0.03);

  if (!s.includeAudio || isExporting) {
    bypassGain.gain.setTargetAtTime(0, now, 0.03);
    retroGain.gain.setTargetAtTime(0, now, 0.03);
    hissGain.gain.setTargetAtTime(0, now, 0.03);
  } else if (s.retroAudio) {
    bypassGain.gain.setTargetAtTime(0, now, 0.03);
    retroGain.gain.setTargetAtTime(params.gain, now, 0.03);
    hissGain.gain.setTargetAtTime(isPlaying ? params.hissLevel : 0, now, 0.05);
  } else {
    bypassGain.gain.setTargetAtTime(1, now, 0.03);
    retroGain.gain.setTargetAtTime(0, now, 0.03);
    hissGain.gain.setTargetAtTime(0, now, 0.03);
  }
}

function loadVideoFile(file) {
  if (!file || !file.type.startsWith("video/")) {
    setStatus("動画ファイルを選択してください。");
    return;
  }

  if (isExporting) {
    abortExport = true;
  }

  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
  }

  currentFile = file;
  currentFileName = file.name.replace(/\.[^/.]+$/, "") || "video";
  objectUrl = URL.createObjectURL(file);
  video.src = objectUrl;
  video.loop = loopToggle.checked;
  video.muted = true;
  video.load();
  setStatus(`読み込み中: ${file.name}`);
}

async function loadMp4Muxer() {
  if (mp4MuxerModule) return mp4MuxerModule;
  mp4MuxerModule = await import(MP4_MUXER_CDN);
  return mp4MuxerModule;
}

async function selectVideoEncoderConfig(width, height, fps, bitrate, hwAccelMode) {
  const codecs = [
    "avc1.640028", // High Profile L4.0
    "avc1.4d0028", // Main Profile L4.0
    "avc1.42001f", // Baseline L3.1
    "avc1.42E01E"  // Baseline L3.0
  ];
  const accelOrder = hwAccelMode === "no-preference"
    ? ["no-preference", "prefer-hardware", "prefer-software"]
    : [hwAccelMode, "no-preference", "prefer-software"];

  for (const hardwareAcceleration of accelOrder) {
    for (const codec of codecs) {
      const config = {
        codec,
        width,
        height,
        framerate: fps,
        bitrate,
        hardwareAcceleration,
        latencyMode: "quality"
      };
      try {
        const res = await VideoEncoder.isConfigSupported(config);
        if (res.supported) return res.config;
      } catch {
        // try next
      }
    }
  }
  return null;
}

function seekVideoTo(timeSec) {
  return new Promise((resolve, reject) => {
    const clamped = Math.max(0, Math.min(timeSec, Math.max(0, (video.duration || 0) - 0.001)));
    let done = false;

    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      resolve();
    }, 4000);

    const onSeeked = () => {
      if (done) return;
      done = true;
      cleanup();
      resolve();
    };

    const onError = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error("動画のシーク中にエラーが発生しました"));
    };

    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };

    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });

    if (Math.abs(video.currentTime - clamped) < 0.0005 && video.readyState >= 2) {
      onSeeked();
      return;
    }
    video.currentTime = clamped;
  });
}

function waitForEncoderQueue(encoder, maxQueue) {
  if (encoder.encodeQueueSize < maxQueue) return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => {
      if (abortExport || encoder.state !== "configured" || encoder.encodeQueueSize < maxQueue) {
        resolve();
        return;
      }
      setTimeout(check, 4);
    };
    if ("ondequeue" in encoder) {
      const onDequeue = () => {
        if (abortExport || encoder.state !== "configured" || encoder.encodeQueueSize < maxQueue) {
          encoder.removeEventListener("dequeue", onDequeue);
          resolve();
        }
      };
      encoder.addEventListener("dequeue", onDequeue);
    }
    check();
  });
}

async function renderProcessedAudioBuffer(file, retroAudio, audioMuffle) {
  const arrayBuffer = await file.arrayBuffer();
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  const decodeCtx = new AudioContextClass();
  let decoded;
  try {
    decoded = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    await decodeCtx.close().catch(() => {});
  }

  const sampleRate = decoded.sampleRate;
  const channels = Math.min(2, Math.max(1, decoded.numberOfChannels));
  const length = decoded.length;

  const offline = new OfflineAudioContext(channels, length, sampleRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;

  if (retroAudio) {
    const params = computeRetroAudioParams(audioMuffle);

    const hp = offline.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = params.highpassHz;
    hp.Q.value = 0.7;

    const lp = offline.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = params.lowpassHz;
    lp.Q.value = 0.8;

    const gain = offline.createGain();
    gain.gain.value = params.gain;

    src.connect(hp);
    hp.connect(lp);
    lp.connect(gain);
    gain.connect(offline.destination);

    // Subtle tape hiss buffer scaled with muffle intensity
    const noiseBuf = offline.createBuffer(1, sampleRate * 2, sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    const noiseSrc = offline.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const hissHp = offline.createBiquadFilter();
    hissHp.type = "highpass";
    hissHp.frequency.value = 1800;

    const nGain = offline.createGain();
    nGain.gain.value = params.hissLevel;

    noiseSrc.connect(hissHp);
    hissHp.connect(nGain);
    nGain.connect(offline.destination);
    noiseSrc.start(0);
  } else {
    src.connect(offline.destination);
  }

  src.start(0);
  return await offline.startRendering();
}

function updateProgressUI(phase, current, total, startMs) {
  const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
  const elapsedSec = Math.max(0.001, (performance.now() - startMs) / 1000);
  const fpsSpeed = current / elapsedSec;
  const remainingSec = fpsSpeed > 0.01 ? (total - current) / fpsSpeed : 0;

  progressPhase.textContent = phase;
  progressPercent.textContent = `${pct}%`;
  progressBarFill.style.width = `${pct}%`;
  metricFrames.textContent = `${current} / ${total}`;
  metricSpeed.textContent = `${fpsSpeed.toFixed(1)} fps`;
  metricElapsed.textContent = formatTime(elapsedSec);
  metricEta.textContent = current > 0 && current < total ? formatTime(remainingSec) : "-";
}

function setExportUI(active) {
  isExporting = active;
  recBadge.classList.toggle("active", active);
  progressPanel.classList.toggle("active", active);
  exportBtn.style.display = active ? "none" : "";
  stopExportBtn.style.display = active ? "" : "none";

  playBtn.disabled = active || !currentFile;
  pauseBtn.disabled = active || !currentFile;
  restartBtn.disabled = active || !currentFile;
  seekBar.disabled = active || !currentFile;
}

async function exportMp4() {
  if (!currentFile || video.readyState < 2 || isExporting) return;

  if (!hasWebCodecs) {
    setStatus("このブラウザはWebCodecsに非対応です。最新のChromeまたはEdgeをご使用ください。", "rec");
    return;
  }

  const s = getSettings();
  const duration = video.duration || 0;
  if (duration <= 0) {
    setStatus("動画の長さを取得できませんでした。", "rec");
    return;
  }

  // H.264 requires even width/height
  const width = Math.max(2, previewCanvas.width & ~1);
  const height = Math.max(2, previewCanvas.height & ~1);
  previewCanvas.width = width;
  previewCanvas.height = height;

  abortExport = false;
  stopLoop();
  video.pause();
  video.muted = true;
  video.loop = false;
  updateAudioRouting();
  setExportUI(true);

  const startMs = performance.now();
  let videoEncoder = null;
  let audioEncoder = null;
  let audioBuffer = null;

  try {
    setStatus("MP4エンコーダーを初期化しています...", "info");
    updateProgressUI("ライブラリ読込中...", 0, 1, startMs);

    const { Muxer, ArrayBufferTarget } = await loadMp4Muxer();
    const videoConfig = await selectVideoEncoderConfig(
      width,
      height,
      s.fps,
      s.exportBitrate,
      s.hwAccelMode
    );
    if (!videoConfig) {
      throw new Error("利用可能なH.264ビデオエンコーダー設定が見つかりませんでした。");
    }

    // Prepare audio via OfflineAudioContext if requested & supported
    let useAudio = false;
    let audioConfig = null;
    if (s.includeAudio && hasAacEncoder) {
      updateProgressUI("音声を一括処理中...", 0, 1, startMs);
      try {
        audioBuffer = await renderProcessedAudioBuffer(currentFile, s.retroAudio, s.audioMuffle);
        const testCfg = {
          codec: "mp4a.40.2",
          sampleRate: audioBuffer.sampleRate,
          numberOfChannels: Math.min(2, audioBuffer.numberOfChannels),
          bitrate: 128000
        };
        const sup = await AudioEncoder.isConfigSupported(testCfg);
        if (sup.supported) {
          audioConfig = sup.config;
          useAudio = true;
        }
      } catch (audioErr) {
        console.warn("音声トラック処理をスキップします:", audioErr);
        audioBuffer = null;
      }
    }

    const muxerConfig = {
      target: new ArrayBufferTarget(),
      video: {
        codec: "avc",
        width,
        height
      },
      fastStart: "in-memory"
    };
    if (useAudio && audioConfig) {
      muxerConfig.audio = {
        codec: "aac",
        numberOfChannels: audioConfig.numberOfChannels,
        sampleRate: audioConfig.sampleRate
      };
    }

    const muxer = new Muxer(muxerConfig);

    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        console.error("VideoEncoderエラー:", err);
        abortExport = true;
      }
    });
    videoEncoder.configure(videoConfig);

    if (useAudio && audioConfig) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (err) => {
          console.error("AudioEncoderエラー:", err);
        }
      });
      audioEncoder.configure(audioConfig);
    }

    // Video frame extraction -> GPU shader -> WebCodecs encode
    const totalFrames = Math.max(1, Math.ceil(duration * s.fps));
    const frameDurationUs = Math.round(1_000_000 / s.fps);
    const keyFrameInterval = Math.max(1, s.fps * 2);

    setStatus(
      `高速変換中 (${videoConfig.hardwareAcceleration === "prefer-hardware" ? "HW優先" : "標準"} / ${width}x${height} / ${s.fps}fps)...`,
      "info"
    );

    for (let i = 0; i < totalFrames; i++) {
      if (abortExport) break;

      const t = i / s.fps;
      await seekVideoTo(t);
      if (abortExport) break;

      renderFrame(t);

      await waitForEncoderQueue(videoEncoder, s.queueLimit);
      if (abortExport) break;

      const frame = new VideoFrame(previewCanvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs
      });

      try {
        videoEncoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      } finally {
        frame.close();
      }

      if (i % 2 === 0 || i === totalFrames - 1) {
        updateProgressUI("映像をGPU加工・MP4エンコード中...", i + 1, totalFrames, startMs);
      }
    }

    if (abortExport) {
      setStatus("書き出しをキャンセルしました。");
      return;
    }

    updateProgressUI("映像エンコードを完了中...", totalFrames, totalFrames, startMs);
    await videoEncoder.flush();

    // Audio encoding
    if (useAudio && audioEncoder && audioBuffer) {
      const sampleRate = audioBuffer.sampleRate;
      const numberOfChannels = audioConfig.numberOfChannels;
      const totalSamples = audioBuffer.length;
      const chunkSize = 1024;

      const channels = [];
      for (let c = 0; c < numberOfChannels; c++) {
        channels.push(audioBuffer.getChannelData(c));
      }

      for (let offset = 0; offset < totalSamples; offset += chunkSize) {
        if (abortExport) break;
        const frames = Math.min(chunkSize, totalSamples - offset);
        const planar = new Float32Array(frames * numberOfChannels);
        for (let c = 0; c < numberOfChannels; c++) {
          planar.set(channels[c].subarray(offset, offset + frames), c * frames);
        }

        const audioData = new AudioData({
          format: "f32-planar",
          sampleRate,
          numberOfFrames: frames,
          numberOfChannels,
          timestamp: Math.round((offset / sampleRate) * 1_000_000),
          data: planar
        });

        try {
          audioEncoder.encode(audioData);
        } finally {
          audioData.close();
        }
      }

      updateProgressUI("音声をAACエンコード中...", totalFrames, totalFrames, startMs);
      await audioEncoder.flush();
    }

    updateProgressUI("MP4ファイルを生成中...", totalFrames, totalFrames, startMs);
    muxer.finalize();

    const buffer = muxer.target.buffer;
    const blob = new Blob([buffer], { type: "video/mp4" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${currentFileName}_retro.mp4`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);

    const elapsedSec = ((performance.now() - startMs) / 1000).toFixed(1);
    const sizeMb = (blob.size / (1024 * 1024)).toFixed(2);
    const audioNote = useAudio ? "音声あり" : "映像のみ";
    setStatus(
      `書き出し完了: ${currentFileName}_retro.mp4 (${sizeMb} MB / ${elapsedSec}秒 / ${audioNote})`,
      "ok"
    );
  } catch (err) {
    console.error(err);
    setStatus(`書き出しエラー: ${err.message}`, "rec");
  } finally {
    if (videoEncoder && videoEncoder.state !== "closed") {
      try { videoEncoder.close(); } catch {}
    }
    if (audioEncoder && audioEncoder.state !== "closed") {
      try { audioEncoder.close(); } catch {}
    }
    video.loop = loopToggle.checked;
    setExportUI(false);
    updateAudioRouting();
    if (video.readyState >= 2) {
      renderFrame(video.currentTime || 0);
    }
  }
}

// Event bindings
dropZone.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", (e) => {
  if (e.target.files && e.target.files[0]) {
    loadVideoFile(e.target.files[0]);
  }
});

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("dragover");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("dragover");
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
    loadVideoFile(e.dataTransfer.files[0]);
  }
});

video.addEventListener("loadedmetadata", () => {
  const maxDim = 960;
  let w = video.videoWidth || 640;
  let h = video.videoHeight || 360;
  if (w > maxDim || h > maxDim) {
    const ratio = Math.min(maxDim / w, maxDim / h);
    w = Math.round(w * ratio);
    h = Math.round(h * ratio);
  }
  // Keep even dimensions for H.264 compatibility
  w = Math.max(2, w & ~1);
  h = Math.max(2, h & ~1);

  previewCanvas.width = w;
  previewCanvas.height = h;
  emptyHint.style.display = "none";

  seekBar.max = video.duration || 0;
  seekBar.value = 0;
  timeTotal.textContent = formatTime(video.duration);
  timeCurrent.textContent = "0:00";

  playBtn.disabled = false;
  pauseBtn.disabled = false;
  restartBtn.disabled = false;
  seekBar.disabled = false;
  exportBtn.disabled = false;

  setStatus(`準備完了 (${w}x${h} / ${formatTime(video.duration)})`);
});

video.addEventListener("loadeddata", () => {
  renderFrame(0);
});

video.addEventListener("timeupdate", () => {
  if (isExporting) return;
  seekBar.value = video.currentTime;
  timeCurrent.textContent = formatTime(video.currentTime);
});

video.addEventListener("play", () => {
  updateAudioRouting();
  startLoop();
});

video.addEventListener("pause", () => {
  updateAudioRouting();
  stopLoop();
});

video.addEventListener("ended", () => {
  updateAudioRouting();
  stopLoop();
});

playBtn.addEventListener("click", async () => {
  if (!currentFile || isExporting) return;
  setupAudioGraph();
  if (audioCtx && audioCtx.state === "suspended") {
    await audioCtx.resume();
  }
  video.muted = false;
  await video.play();
  updateAudioRouting();
});

pauseBtn.addEventListener("click", () => {
  video.pause();
});

restartBtn.addEventListener("click", () => {
  video.currentTime = 0;
  renderFrame(0);
});

loopToggle.addEventListener("change", () => {
  if (!isExporting) {
    video.loop = loopToggle.checked;
  }
});

seekBar.addEventListener("input", () => {
  if (isExporting) return;
  const t = parseFloat(seekBar.value);
  video.currentTime = t;
  renderFrame(t);
});

exportBtn.addEventListener("click", exportMp4);
stopExportBtn.addEventListener("click", () => {
  abortExport = true;
  setStatus("キャンセル処理中...", "rec");
});

document.querySelectorAll(".preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => applyPreset(btn.dataset.preset));
});

controlIds.forEach((id) => {
  $(id).addEventListener("input", () => {
    updateValueLabels();
    if (video.readyState >= 2 && !isExporting) renderFrame(video.currentTime || 0);
  });
});

$("queueLimit").addEventListener("input", updateValueLabels);
$("showDate").addEventListener("change", () => {
  if (video.readyState >= 2 && !isExporting) renderFrame(video.currentTime || 0);
});
$("dateText").addEventListener("input", () => {
  if (video.readyState >= 2 && !isExporting) renderFrame(video.currentTime || 0);
});
$("includeAudio").addEventListener("change", updateAudioRouting);
$("retroAudio").addEventListener("change", updateAudioRouting);

const audioMuffleInput = $("audioMuffle");
if (audioMuffleInput) {
  audioMuffleInput.addEventListener("input", () => {
    updateValueLabels();
    updateAudioRouting();
  });
}

// Initialize UI & browser capability badges
updateValueLabels();
detectCapabilities();
