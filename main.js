'use strict';

const obsidian = require('obsidian');

/* ================================================================
   Effect Registry — 可扩展效果注册表
   要添加新效果：注册条目 + 提供 GLSL 片段着色器 + 引擎即可
   ================================================================ */

const EFFECT_REGISTRY = new Map();

function registerEffect(id, def) {
  EFFECT_REGISTRY.set(id, def);
}

/* ---- 注册内置效果 ---- */

registerEffect('water', {
  name: '🌊 水波纹',
  type: 'webgl',
  description: '多重涟漪在水面扩散',
  needsImage: true,
});

registerEffect('rain', {
  name: '🌧️ 下雨',
  type: 'webgl',
  description: '雨丝下落 + 玻璃水滴折射滑落',
  needsImage: true,
});

registerEffect('flow', {
  name: '🏞️ 河流流动',
  type: 'webgl',
  description: '多层水流方向性扭曲',
  needsImage: true,
});

registerEffect('snow', {
  name: '❄️ 飘雪',
  type: 'snow',
  description: '雪花粒子飘落（4 层大小递进）',
  needsImage: true,
});

registerEffect('video', {
  name: '🎬 视频',
  type: 'video',
  description: '本地视频文件',
  needsImage: false,
});

registerEffect('image', {
  name: '🖼️ 静态图片',
  type: 'image',
  description: 'Vault 内或本地图片',
  needsImage: false,
});

/* ================================================================
   GLSL 着色器源码
   ================================================================ */

const VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_texCoord;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
  v_texCoord = a_position * 0.5 + 0.5;
}`;

const WATER_RIPPLE_FRAG = `
precision highp float;
varying vec2 v_texCoord;
uniform sampler2D u_texture;
uniform float u_time;
uniform vec2 u_resolution;
uniform float u_intensity;
uniform float u_speed;
void main() {
  vec2 uv = v_texCoord;
  float aspect = u_resolution.x / u_resolution.y;
  float t = u_time * u_speed * 0.6;
  float r1 = sin(length((uv - vec2(0.32, 0.48)) * vec2(aspect, 1.0)) * 22.0 - t * 1.4) * 0.010;
  float r2 = sin(length((uv - vec2(0.68, 0.42)) * vec2(aspect, 1.0)) * 16.0 - t * 1.1) * 0.008;
  float r3 = sin(length((uv - vec2(0.50, 0.62)) * vec2(aspect, 1.0)) * 19.0 - t * 0.85) * 0.009;
  float r4 = cos(length((uv - vec2(0.25, 0.72)) * vec2(aspect, 1.0)) * 13.0 - t * 1.6) * 0.007;
  float r5 = cos(length((uv - vec2(0.75, 0.28)) * vec2(aspect, 1.0)) * 11.0 - t * 1.2) * 0.006;
  float distortion = (r1 + r2 + r3 + r4 + r5) * u_intensity;
  vec2 duv = uv + distortion * vec2(1.0 / aspect, 1.0);
  duv = clamp(duv, vec2(0.001), vec2(0.999));
  gl_FragColor = texture2D(u_texture, duv);
}`;

const RAIN_FRAG = `
precision highp float;
varying vec2 v_texCoord;
uniform sampler2D u_texture;
uniform float u_time;
uniform vec2 u_resolution;
uniform float u_intensity;
uniform float u_speed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash1(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  vec2 uv = v_texCoord;
  float aspect = u_resolution.x / u_resolution.y;
  float t = u_time * u_speed;
  vec3 color = texture2D(u_texture, uv).rgb;

  /* Layer 1: 空中雨丝 */
  int streakCount = int(60.0 * u_intensity);
  float streakContribution = 0.0;
  for (int i = 0; i < 60; i++) {
    if (i >= streakCount) break;
    float fi = float(i) / 60.0;
    float seed = fi * 937.2 + 42.0;
    float sx = hash1(seed);
    float jitter = (hash1(seed + 1.234) - 0.5) * 0.004;
    float speed = 0.35 + hash1(seed + 5.67) * 0.5;
    float yBase = fract(hash1(seed + 10.11) + t * 0.18 * speed);
    float streakLen = 0.02 + hash1(seed + 3.45) * 0.04;
    float streakTop = yBase;
    float streakBot = yBase - streakLen;
    if (streakBot < 0.0) streakBot += 1.0;
    float dx = (uv.x + jitter) - sx;
    float lineWidth = 0.0008 + hash1(seed + 7.89) * 0.0015;
    float inStreak = 0.0;
    if (streakBot < streakTop) {
      if (uv.y > streakBot && uv.y < streakTop && abs(dx) < lineWidth) {
        inStreak = 1.0 - abs(dx) / lineWidth;
        float fadeTop = smoothstep(streakTop, streakTop - 0.008, uv.y);
        float fadeBot = smoothstep(streakBot, streakBot + 0.008, uv.y);
        inStreak *= fadeTop * fadeBot;
      }
    } else {
      if ((uv.y > streakBot || uv.y < streakTop) && abs(dx) < lineWidth) {
        inStreak = 1.0 - abs(dx) / lineWidth;
        if (uv.y > streakBot) inStreak *= smoothstep(streakBot, streakBot + 0.008, uv.y);
        if (uv.y < streakTop) inStreak *= smoothstep(streakTop, streakTop - 0.008, uv.y);
      }
    }
    float brightness = 0.15 + hash1(seed + 20.0) * 0.2;
    streakContribution += inStreak * brightness;
  }
  color = mix(color, color + 0.25, min(streakContribution * 0.7, 0.35));

  /* Layer 2: 玻璃水滴 — 合并 + 重力滑落 + 折射 */
  int gridCols = 8, gridRows = 6;
  float numDrops = 35.0 * u_intensity;
  for (int g = 0; g < 48; g++) {
    if (float(g) >= numDrops) break;
    float fi = float(g) / 48.0;
    vec2 seed2 = vec2(fi * 317.7, fi * 511.9);
    int col = g % gridCols, row = g / gridCols;
    float cellW = 1.0 / float(gridCols), cellH = 1.0 / float(gridRows);
    float ox = (hash(seed2) - 0.5) * cellW * 0.7;
    float oy = (hash(seed2 + 1.0) - 0.5) * cellH * 0.7;
    float baseX = (float(col) + 0.5) / float(gridCols) + ox;
    float baseY = (float(row) + 0.5) / float(gridRows) + oy;
    float radius = 0.012 + hash(seed2 + 2.0) * 0.022;
    float volume = radius * radius;
    vec2 mergedPos = vec2(baseX, baseY);
    float mergedVol = volume;
    float didMerge = 0.0;
    for (int dc = -1; dc <= 1; dc++) {
      for (int dr = -1; dr <= 1; dr++) {
        if (dc == 0 && dr == 0) continue;
        int nc = col + dc, nr = row + dr;
        if (nc < 0 || nc >= gridCols || nr < 0 || nr >= gridRows) continue;
        int ng = nr * gridCols + nc;
        float nfi = float(ng) / 48.0;
        vec2 nseed = vec2(nfi * 317.7, nfi * 511.9);
        float nox = (hash(nseed) - 0.5) * cellW * 0.7;
        float noy = (hash(nseed + 1.0) - 0.5) * cellH * 0.7;
        float nx = (float(nc) + 0.5) / float(gridCols) + nox;
        float ny = (float(nr) + 0.5) / float(gridRows) + noy;
        float nradius = 0.012 + hash(nseed + 2.0) * 0.022;
        float nvol = nradius * nradius;
        float dist = length(vec2(nx - baseX, ny - baseY));
        if (dist < (radius + nradius) * 1.2 && ng > g) {
          mergedPos = (mergedPos * mergedVol + vec2(nx, ny) * nvol) / (mergedVol + nvol);
          mergedVol += nvol;
          didMerge = 1.0;
          radius = sqrt(mergedVol);
        }
      }
    }
    float slideSpeed = 0.02 + radius * 2.5;
    float slideOffset = fract(hash(seed2 + 3.0) + t * 0.12 * slideSpeed);
    float dropY = mergedPos.y - slideOffset;
    float resetThreshold = -0.1;
    float actualY = dropY;
    float trailStart = mergedPos.y, trailEnd = dropY;
    if (dropY < resetThreshold) {
      actualY = dropY + 1.0 + resetThreshold;
      trailStart = actualY; trailEnd = actualY;
    }
    float dropAlpha = 0.45 + didMerge * 0.25;
    vec2 dpos = vec2(mergedPos.x, actualY);
    float dpr = radius;
    float pxDist = length((uv - dpos) * vec2(aspect, 1.0));
    if (pxDist < dpr) {
      float distortion = (1.0 - pxDist / dpr);
      distortion = distortion * distortion * 0.15;
      vec2 refractDir = (uv - dpos) * vec2(1.0, 1.0);
      vec2 refractUV = uv + refractDir * distortion;
      refractUV = clamp(refractUV, 0.001, 0.999);
      vec3 dropColor = texture2D(u_texture, refractUV).rgb;
      dropColor *= 0.82;
      float edge = smoothstep(dpr * 0.7, dpr, pxDist);
      dropColor = mix(dropColor * 1.2, dropColor, edge);
      color = mix(color, dropColor, dropAlpha);
    }
    if (trailEnd < trailStart) {
      float inTrail = 0.0;
      float trailWidth = dpr * 0.4;
      float hDist = abs(uv.x - mergedPos.x);
      if (uv.y > trailEnd && uv.y < trailStart && hDist < trailWidth) {
        inTrail = (1.0 - hDist / trailWidth);
        float fadeTop = smoothstep(trailStart, trailStart - 0.02, uv.y);
        float fadeBot = smoothstep(trailEnd, trailEnd + 0.03, uv.y);
        inTrail *= fadeTop * fadeBot;
        color = mix(color, color * 0.75, inTrail * dropAlpha * 0.5);
      }
    }
  }
  color = mix(color, color * vec3(0.82, 0.90, 1.0), 0.07 * u_intensity);
  gl_FragColor = vec4(color, 1.0);
}`;

const FLOW_FRAG = `
precision highp float;
varying vec2 v_texCoord;
uniform sampler2D u_texture;
uniform float u_time;
uniform vec2 u_resolution;
uniform float u_intensity;
uniform float u_speed;
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fbm(vec2 p) {
  float value = 0.0, amplitude = 0.5, frequency = 1.0;
  for (int i = 0; i < 4; i++) {
    value += amplitude * hash2(floor(p * frequency));
    frequency *= 2.0; amplitude *= 0.5;
  }
  return value;
}
void main() {
  vec2 uv = v_texCoord;
  float aspect = u_resolution.x / u_resolution.y;
  float t = u_time * u_speed * 0.3;
  float flow1 = sin(uv.y * 8.0 + t) * cos(uv.x * 5.0 + t * 1.3) * 0.012;
  float flow2 = sin(uv.y * 12.0 - t * 0.7) * cos(uv.x * 7.0 - t * 0.9) * 0.008;
  float flow3 = fbm(uv * 6.0 + t * 0.5) * 0.015;
  float waterMask = smoothstep(0.35, 0.55, uv.y) * (1.0 - smoothstep(0.7, 0.85, uv.y));
  waterMask = max(waterMask, 0.3);
  float totalFlow = (flow1 + flow2 + flow3) * u_intensity * waterMask;
  vec2 duv = uv + vec2(totalFlow * 2.5, totalFlow * 0.6);
  duv = clamp(duv, 0.001, 0.999);
  vec3 color = texture2D(u_texture, duv).rgb;
  float shimmer = fbm(uv * 20.0 + t * 0.6) * waterMask * 0.06 * u_intensity;
  color += shimmer;
  gl_FragColor = vec4(color, 1.0);
}`;

/* ================================================================
   ShaderEngine — WebGL 着色器渲染引擎
   ================================================================ */

class ShaderEngine {
  constructor(canvas, effectType, imageSrc) {
    this.canvas = canvas;
    this.effectType = effectType;
    this.imageSrc = imageSrc;
    this.animFrameId = null;
    this.startTime = performance.now();
    this.gl = null;
    this.program = null;
    this.texture = null;
    this._initialized = false;
    this._params = { intensity: 1.0, speed: 1.0 };
    this._destroyed = false;
    this._init();
  }

  _init() {
    const gl = this.canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: true, preserveDrawingBuffer: false });
    if (!gl) { console.warn('[Wallpaper] WebGL 不可用'); return; }
    this.gl = gl;
    const fragMap = { water: WATER_RIPPLE_FRAG, rain: RAIN_FRAG, flow: FLOW_FRAG };
    const fragSrc = fragMap[this.effectType] || WATER_RIPPLE_FRAG;
    const vs = this._compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, fragSrc);
    if (!vs || !fs) return;
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('[Wallpaper] 着色器链接失败:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return;
    }
    this.program = program;
    const vertices = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, 'a_position');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([200, 50, 50, 255]));
    this.texture = texture;
    if (this.imageSrc) this._loadImageTexture(this.imageSrc);
    this._uniforms = {
      texture: gl.getUniformLocation(program, 'u_texture'),
      time: gl.getUniformLocation(program, 'u_time'),
      resolution: gl.getUniformLocation(program, 'u_resolution'),
      intensity: gl.getUniformLocation(program, 'u_intensity'),
      speed: gl.getUniformLocation(program, 'u_speed'),
    };
    this._resize();
    this._initialized = true;
    this._render();
  }

  _compileShader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn('[Wallpaper] 着色器编译失败:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  _loadImageTexture(src) {
    const gl = this.gl;
    const img = new Image();
    img.onload = () => {
      if (this._destroyed || !this.gl) return;
      try {
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        if (this._isPowerOf2(img.width) && this._isPowerOf2(img.height)) {
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        }
      } catch (e) { console.warn('[Wallpaper] 纹理上传失败:', e.message); }
    };
    img.onerror = () => { console.warn('[Wallpaper] 纹理加载失败:', src); };
    img.src = src;
  }

  _isPowerOf2(n) { return n && (n & (n - 1)) === 0; }

  setParams(params) {
    if (params.intensity !== undefined) this._params.intensity = params.intensity;
    if (params.speed !== undefined) this._params.speed = params.speed;
  }

  updateTexture(src) {
    if (src !== this.imageSrc) { this.imageSrc = src; this._loadImageTexture(src); }
  }

  _resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth * dpr;
    const h = this.canvas.clientHeight * dpr;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      if (this.gl) this.gl.viewport(0, 0, w, h);
    }
  }

  _render() {
    if (this._destroyed || !this._initialized) return;
    const gl = this.gl;
    this._resize();
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this._uniforms.texture, 0);
    gl.uniform1f(this._uniforms.time, (performance.now() - this.startTime) * 0.001);
    gl.uniform2f(this._uniforms.resolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(this._uniforms.intensity, this._params.intensity);
    gl.uniform1f(this._uniforms.speed, this._params.speed);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.animFrameId = requestAnimationFrame(() => this._render());
  }

  destroy() {
    this._destroyed = true;
    if (this.animFrameId) { cancelAnimationFrame(this.animFrameId); this.animFrameId = null; }
    if (this.gl) {
      const gl = this.gl;
      if (this.program) gl.deleteProgram(this.program);
      if (this.texture) gl.deleteTexture(this.texture);
      const ext = gl.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
      this.gl = null;
    }
  }
}

/* ================================================================
   SnowEngine — Canvas 2D 雪花粒子系统
   ================================================================ */

class SnowEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this._particles = [];
    this._animFrameId = null;
    this._destroyed = false;
    this._params = { intensity: 1.0, speed: 1.0 };
    this._initParticles();
    this._render();
  }

  _initParticles() {
    const count = Math.floor(150 * this._params.intensity);
    const normalCount = Math.floor(count * 0.9);
    const now = performance.now();
    for (let i = 0; i < normalCount; i++) {
      const r = 0.5 + Math.random() * 3.0;
      this._particles.push({
        x: Math.random(), y: Math.random(), r,
        speedY: 0.02 + Math.random() * 0.08,
        speedX: (Math.random() - 0.5) * 0.03,
        opacity: 0.25 + Math.random() * 0.65,
        wobbleAmp: 0.0003 + Math.random() * 0.001,
        wobbleFreq: 0.3 + Math.random() * 1.2,
        sizeRatio: r / 3.5,
        _spawnedAt: now,
      });
    }
    for (let i = 0; i < count - normalCount; i++) {
      const r = 3.5 + Math.random() * 2.5;
      this._particles.push({
        x: Math.random(), y: Math.random(), r,
        speedY: 0.01 + Math.random() * 0.04,
        speedX: (Math.random() - 0.5) * 0.02,
        opacity: 0.10 + Math.random() * 0.25,
        wobbleAmp: 0.0002 + Math.random() * 0.0008,
        wobbleFreq: 0.2 + Math.random() * 0.8,
        sizeRatio: r / 6.0,
        _spawnedAt: now,
      });
    }
  }

  setParams(params) {
    if (params.intensity !== undefined) { this._params.intensity = params.intensity; this._initParticles(); }
    if (params.speed !== undefined) this._params.speed = params.speed;
  }

  _resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth * dpr;
    const h = this.canvas.clientHeight * dpr;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
  }

  _render() {
    if (this._destroyed) return;
    this._resize();
    const ctx = this.ctx;
    const w = this.canvas.width, h = this.canvas.height;
    const dt = 0.016 * this._params.speed;
    ctx.clearRect(0, 0, w, h);
    for (const p of this._particles) {
      p.y += p.speedY * dt;
      p.x += p.speedX * dt + Math.sin(p.y * p.wobbleFreq * 10) * p.wobbleAmp * dt * 60;
      if (p.y > 1.02) { p.y = -0.02; p.x = Math.random(); p._spawnedAt = performance.now(); }
      if (p.x < -0.02) p.x = 1.02;
      if (p.x > 1.02) p.x = -0.02;
      const px = p.x * w, py = p.y * h;
      const dpr = window.devicePixelRatio || 1;
      const r = p.r * dpr;
      const sr = p.sizeRatio;
      // 新粒子渐入（防止 intensity 调高时瞬移闪烁）
      const fadeIn = Math.min(1, (performance.now() - (p._spawnedAt || 0)) / 500);
      const alpha = p.opacity * fadeIn;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      if (sr < 0.35) ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
      else if (sr < 0.55) ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.8})`;
      else if (sr < 0.75) ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.55})`;
      else ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.35})`;
      ctx.fill();
      if (sr > 0.35) {
        const glowSize = r * (1.0 + sr * 3.5);
        ctx.beginPath();
        ctx.arc(px, py, glowSize, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha * sr * 0.25})`;
        ctx.fill();
      }
    }
    this._animFrameId = requestAnimationFrame(() => this._render());
  }

  destroy() {
    this._destroyed = true;
    if (this._animFrameId) { cancelAnimationFrame(this._animFrameId); this._animFrameId = null; }
  }
}

/* ================================================================
   ClickSparkEngine — 点击火花粒子系统
   ================================================================ */

class ClickSparkEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this._particles = [];
    this._animFrameId = null;
    this._destroyed = false;
    this._onClick = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this._spawn((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
    };
    document.body.addEventListener('click', this._onClick, true);
    this._render();
  }

  _spawn(nx, ny) {
    const count = 8 + Math.floor(Math.random() * 14);
    const baseHue = 25 + Math.random() * 20;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6;
      const speed = 0.002 + Math.random() * 0.015;
      this._particles.push({
        x: nx, y: ny, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.002,
        life: 1.0, decay: 0.012 + Math.random() * 0.04, size: 1.0 + Math.random() * 2.5,
        hue: baseHue + Math.random() * 30, gravity: 0.00005 + Math.random() * 0.00025,
      });
    }
  }

  _resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth * dpr, h = this.canvas.clientHeight * dpr;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
  }

  _render() {
    if (this._destroyed) return;
    this._resize();
    const ctx = this.ctx;
    const w = this.canvas.width, h = this.canvas.height;
    if (this._particles.length > 0) ctx.clearRect(0, 0, w, h);
    this._particles = this._particles.filter(p => {
      p.x += p.vx; p.y += p.vy; p.vy += p.gravity;
      p.vx *= 0.985; p.vy *= 0.985;
      p.life -= p.decay;
      if (p.life <= 0) return false;
      const px = p.x * w, py = p.y * h;
      const dpr = window.devicePixelRatio || 1;
      const r = p.size * dpr;
      ctx.beginPath(); ctx.arc(px, py, r * 2.0, 0, Math.PI * 2);
      ctx.fillStyle = `hsla(${p.hue}, 100%, 65%, ${p.life * 0.2})`; ctx.fill();
      ctx.beginPath(); ctx.arc(px, py, r * 0.6, 0, Math.PI * 2);
      ctx.fillStyle = `hsla(${p.hue}, 80%, 90%, ${p.life})`; ctx.fill();
      ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = `hsla(${p.hue}, 100%, 70%, ${p.life * 0.85})`; ctx.fill();
      return true;
    });
    this._animFrameId = requestAnimationFrame(() => this._render());
  }

  destroy() {
    this._destroyed = true;
    if (this._animFrameId) cancelAnimationFrame(this._animFrameId);
    document.body.removeEventListener('click', this._onClick, true);
    this._particles = [];
  }
}

/* ================================================================
   File Pickers
   ================================================================ */

class ImagePickerModal extends obsidian.SuggestModal {
  constructor(app, onSelect) { super(app); this.onSelect = onSelect; }
  getSuggestions(query) {
    const exts = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg']);
    const q = query.toLowerCase();
    return this.app.vault.getFiles().filter(f => exts.has(f.extension.toLowerCase()) && f.path.toLowerCase().includes(q));
  }
  renderSuggestion(file, el) { el.setText(file.path); }
  onChooseSuggestion(file) { this.onSelect(file.path); }
}

class VideoPickerModal extends obsidian.SuggestModal {
  constructor(app, onSelect) { super(app); this.onSelect = onSelect; }
  getSuggestions(query) {
    const exts = new Set(['mp4', 'webm', 'mov', 'mkv', 'avi']);
    const q = query.toLowerCase();
    return this.app.vault.getFiles().filter(f => exts.has(f.extension.toLowerCase()) && f.path.toLowerCase().includes(q));
  }
  renderSuggestion(file, el) { el.setText(file.path); }
  onChooseSuggestion(file) { this.onSelect(file.path); }
}

/* ================================================================
   Settings Tab
   ================================================================ */

class WallpaperSettingTab extends obsidian.PluginSettingTab {
  constructor(plugin) { super(plugin.app, plugin); this.plugin = plugin; }

  display() {
    const p = this.plugin;
    const s = p.settings;
    this.containerEl.empty();
    this.containerEl.createEl('h2', { text: 'Video Wallpaper v2.0' });
    this.containerEl.createEl('p', {
      text: '全窗口动态壁纸引擎 — 选择效果类型，设置参数。',
      attr: { style: 'color:var(--text-faint);margin-bottom:16px;' }
    });

    // ========== 壁纸类型 ==========
    this.containerEl.createEl('h3', { text: '壁纸类型' });
    const typeDesc = new DocumentFragment();
    typeDesc.createSpan({ text: '切换不同类型的壁纸。WebGL 着色器需要一张底图，视频/图片各自独立。' });
    const typeOptions = {};
    for (const [id, def] of EFFECT_REGISTRY) {
      typeOptions[id] = def.name;
    }
    typeOptions['none'] = '⛔ 无壁纸';
    new obsidian.Setting(this.containerEl)
      .setName('当前效果')
      .setDesc(typeDesc)
      .addDropdown(cb => cb
        .addOptions(typeOptions)
        .setValue(s.wallpaperType || 'none')
        .onChange(async (value) => {
          s.wallpaperType = value;
          await p.saveSettings();
          p.applyWallpaper();
          // 刷新面板以显示对应参数
          this.display();
        }));

    // ========== 视频参数 ==========
    if (s.wallpaperType === 'video') {
      this._buildVideoSettings(p, s);
    }

    // ========== 图片参数（image / webgl / snow） ==========
    const effect = EFFECT_REGISTRY.get(s.wallpaperType);
    if (effect && effect.type === 'image') {
      this._buildImageSettings(p, s);
    }
    if (effect && (effect.type === 'webgl' || effect.type === 'snow')) {
      this._buildImageSettings(p, s);
      this._buildShaderParams(p, s);
    }

    // ========== 全局设置 ==========
    this.containerEl.createEl('h3', { text: '全局' });
    new obsidian.Setting(this.containerEl)
      .setName('点击火花')
      .setDesc('在 Obsidian 任意位置点击时散出橙黄色火花粒子')
      .addToggle(cb => cb
        .setValue(s.sparkEnabled !== false)
        .onChange(async (value) => {
          s.sparkEnabled = value;
          await p.saveSettings();
          if (value) p._ensureSpark(); else p._removeSpark();
        }));

    this.containerEl.createEl('hr');
    this.containerEl.createEl('div', {
      text: 'Video Wallpaper v2.0 · Steam Wallpaper Engine 风格 · 可扩展效果系统',
      attr: { style: 'font-size:0.8em;color:var(--text-faint);text-align:center;' }
    });
  }

  _buildVideoSettings(p, s) {
    this.containerEl.createEl('h3', { text: '视频参数' });
    new obsidian.Setting(this.containerEl)
      .setName('视频路径')
      .setDesc('Vault 内文件 或 file:/// 本地路径')
      .addText(cb => {
        cb.setPlaceholder('videos/demo.mp4 或 file:///Users/.../video.mp4')
          .setValue(s.videoPath || '');
        this._videoInput = cb.inputEl;
        cb.onChange(async (value) => { s.videoPath = value; await p.saveSettings(); p.applyWallpaper(); });
      })
      .addButton(cb => cb.setButtonText('浏览').onClick(() => {
        new VideoPickerModal(this.app, (path) => {
          s.videoPath = path; p.saveSettings().then(() => p.applyWallpaper());
          if (this._videoInput) this._videoInput.value = path;
        }).open();
      }));
    new obsidian.Setting(this.containerEl)
      .setName('视频适配')
      .addDropdown(cb => cb
        .addOption('cover', '铺满裁剪').addOption('contain', '完整显示').addOption('fill', '拉伸')
        .setValue(s.videoFit || 'cover')
        .onChange(async (v) => { s.videoFit = v; await p.saveSettings();
          const el = document.querySelector('.ovw-video-bg'); if (el) el.style.objectFit = v; }));
    new obsidian.Setting(this.containerEl)
      .setName('播放速度')
      .addSlider(cb => cb.setLimits(0.25, 2.0, 0.25).setValue(s.videoSpeed || 1.0).setDynamicTooltip()
        .onChange(async (v) => { s.videoSpeed = v; await p.saveSettings();
          const el = document.querySelector('.ovw-video-bg'); if (el) el.playbackRate = v; }));
    new obsidian.Setting(this.containerEl)
      .setName('视频音频')
      .addToggle(cb => cb.setValue(!(s.videoMuted ?? true))
        .onChange(async (v) => { s.videoMuted = !v; await p.saveSettings(); p._syncAudioToggle(); }));
  }

  _buildImageSettings(p, s) {
    this.containerEl.createEl('h3', { text: '底图' });
    new obsidian.Setting(this.containerEl)
      .setName('图片路径')
      .setDesc('Vault 内图片或 file:/// 本地路径')
      .addText(cb => {
        cb.setPlaceholder('images/bg.jpg 或 file:///Users/.../bg.jpg')
          .setValue(s.imagePath || '');
        this._imageInput = cb.inputEl;
        cb.onChange(async (value) => { s.imagePath = value; await p.saveSettings(); p.applyWallpaper(); });
      })
      .addButton(cb => cb.setButtonText('浏览').onClick(() => {
        new ImagePickerModal(this.app, (path) => {
          s.imagePath = path; p.saveSettings().then(() => p.applyWallpaper());
          if (this._imageInput) this._imageInput.value = path;
        }).open();
      }));
  }

  _buildShaderParams(p, s) {
    this.containerEl.createEl('h3', { text: '动效参数' });
    new obsidian.Setting(this.containerEl)
      .setName('动效强度')
      .addSlider(cb => cb.setLimits(10, 100, 5).setValue(s.shaderIntensity ?? 50).setDynamicTooltip()
        .onChange(async (v) => { s.shaderIntensity = v; await p.saveSettings(); p._applyShaderParams(); }));
    new obsidian.Setting(this.containerEl)
      .setName('动效速度')
      .addSlider(cb => cb.setLimits(10, 100, 5).setValue(s.shaderSpeed ?? 50).setDynamicTooltip()
        .onChange(async (v) => { s.shaderSpeed = v; await p.saveSettings(); p._applyShaderParams(); }));
  }
}

/* ================================================================
   Plugin — WallpaperEngine 主体
   ================================================================ */

class VideoWallpaperPlugin extends obsidian.Plugin {
  async loadSettings() {
    this.settings = Object.assign({
      wallpaperType: 'none',
      videoPath: '', videoSpeed: 1.0, videoFit: 'cover', videoMuted: true,
      imagePath: '',
      shaderIntensity: 50, shaderSpeed: 50,
      sparkEnabled: true,
    }, await this.loadData());
  }

  async saveSettings() { await this.saveData(this.settings); }

  async onload() {
    console.log('[Wallpaper] 加载 v2.0');
    await this.loadSettings();

    this._shaderEngine = null;
    this._snowEngine = null;
    this._clickSparkEngine = null;
    this._lastVideoPath = null;
    this._lastVideoSrc = null;
    this._blobUrls = [];
    this._lastEffectType = null;

    this.addSettingTab(new WallpaperSettingTab(this));
    this.applyWallpaper();
    if (this.settings.sparkEnabled) this._ensureSpark();

    this.registerEvent(this.app.workspace.on('layout-change', () => {
      if (this._layoutDebounceTimer) clearTimeout(this._layoutDebounceTimer);
      this._layoutDebounceTimer = setTimeout(() => {
        const type = this.settings.wallpaperType;
        if (type && type !== 'none') {
          this.applyWallpaper();
        }
        if (this.settings.sparkEnabled) this._ensureSpark();
      }, 300);
    }));
  }

  onunload() {
    console.log('[Wallpaper] 卸载');
    this._cleanupAll();
    if (this._blobUrls) { this._blobUrls.forEach(url => URL.revokeObjectURL(url)); this._blobUrls = []; }
  }

  /* ================================================================
     Unified Wallpaper Apply
     ================================================================ */

  applyWallpaper() {
    const type = this.settings.wallpaperType || 'none';
    if (type === this._lastEffectType && this._wallpaperExists(type)) {
      // 效果类型未变且元素已存在 → 只刷新参数
      this._refreshParams(type);
      return;
    }

    // 效果类型变了 → 全量清理重建
    this._cleanupAll();
    this._lastEffectType = type;

    switch (type) {
      case 'none': break;
      case 'video': this._applyVideo(); break;
      case 'image': this._applyImage(); break;
      case 'water': case 'rain': case 'flow': this._applyWebGL(type); break;
      case 'snow': this._applySnow(); break;
    }

    if (this.settings.sparkEnabled) this._ensureSpark();
  }

  _wallpaperExists(type) {
    switch (type) {
      case 'none': return true;
      case 'video': return !!document.querySelector('.ovw-video-bg');
      case 'image': return !!document.querySelector('.ovw-image-bg');
      case 'water': case 'rain': case 'flow': return !!document.querySelector('.ovw-shader-bg');
      case 'snow': return !!document.querySelector('.ovw-image-bg') && !!document.querySelector('.ovw-snow-bg');
      default: return false;
    }
  }

  _refreshParams(type) {
    switch (type) {
      case 'video': {
        const v = document.querySelector('.ovw-video-bg');
        if (v) {
          // 视频路径变了 → 重新设置 src（无需切类型再切回来）
          const newPath = this.settings.videoPath;
          if (newPath && newPath !== this._lastVideoPath) {
            const oldSrc = this._lastVideoSrc;
            const newSrc = this._resolveVideoSrc(newPath);
            v.src = newSrc;
            v.load();
            v.play().catch(() => {});
            if (oldSrc && oldSrc.startsWith('blob:')) URL.revokeObjectURL(oldSrc);
            this._lastVideoPath = newPath;
            this._lastVideoSrc = newSrc;
          }
          v.playbackRate = this.settings.videoSpeed || 1.0;
          v.style.objectFit = this.settings.videoFit || 'cover';
        }
        this._ensureAudioToggle();
        break;
      }
      case 'water': case 'rain': case 'flow': this._applyShaderParams(); break;
      case 'snow': this._applyShaderParams(); break;
    }
  }

  /* ---- 清理 ---- */

  _cleanupAll() {
    // 销毁所有引擎
    if (this._shaderEngine) { this._shaderEngine.destroy(); this._shaderEngine = null; }
    if (this._snowEngine) { this._snowEngine.destroy(); this._snowEngine = null; }
    if (this._clickSparkEngine) { this._clickSparkEngine.destroy(); this._clickSparkEngine = null; }
    // 移除 DOM（querySelectorAll 安全处理重复情况）
    for (const cls of ['ovw-video-bg', 'ovw-image-bg', 'ovw-shader-bg', 'ovw-snow-bg', 'ovw-audio-toggle', 'ovw-click-spark-bg']) {
      document.querySelectorAll(`.${cls}`).forEach(el => {
        if (el.tagName === 'VIDEO') { el.pause(); el.removeAttribute('src'); el.load(); }
        el.remove();
      });
    }
    // 全面清理 blob URL
    if (this._blobUrls) { this._blobUrls.forEach(url => URL.revokeObjectURL(url)); this._blobUrls = []; }
    if (this._lastVideoSrc && this._lastVideoSrc.startsWith('blob:')) { URL.revokeObjectURL(this._lastVideoSrc); }
    this._lastVideoPath = null; this._lastVideoSrc = null;
  }

  /* ---- 视频 ---- */

  _applyVideo() {
    const path = this.settings.videoPath;
    if (!path) return;
    const src = this._resolveVideoSrc(path);
    const video = document.createElement('video');
    video.className = 'ovw-video-bg';
    video.autoplay = true; video.loop = true; video.playsInline = true;
    video.muted = this.settings.videoMuted !== false;
    video.playbackRate = this.settings.videoSpeed || 1.0;
    video.style.objectFit = this.settings.videoFit || 'cover';
    video.setAttribute('playsinline', '');
    video.addEventListener('loadeddata', () => { video.play().catch(() => {}); });
    video.addEventListener('error', () => { console.warn('[Wallpaper] 视频加载失败:', path); });
    document.body.insertBefore(video, document.body.firstChild);
    video.src = src;
    video.load();
    this._ensureAudioToggle();
    this._lastVideoPath = path; this._lastVideoSrc = src;
  }

  _resolveVideoSrc(path) {
    if (/^file:\/\/\//i.test(path)) return this._createBlobUrl(path);
    if (path.startsWith('/')) return this._createBlobUrl('file://' + path);
    try { return this.app.vault.adapter.getResourcePath(path); }
    catch (e) { return this._createBlobUrl('file://' + path); }
  }

  _createBlobUrl(fileUrl) {
    try {
      const fs = require('fs'), pathModule = require('path');
      let fp = fileUrl.replace(/^file:\/\/\//, '/').replace(/^file:\/\//, '/');
      fp = decodeURIComponent(fp);
      const buffer = fs.readFileSync(fp);
      const ext = pathModule.extname(fp).toLowerCase();
      const mimeMap = { '.mp4':'video/mp4', '.webm':'video/webm', '.mov':'video/quicktime', '.mkv':'video/x-matroska', '.avi':'video/x-msvideo' };
      const blob = new Blob([buffer], { type: mimeMap[ext] || 'video/mp4' });
      const blobUrl = URL.createObjectURL(blob);
      if (!this._blobUrls) this._blobUrls = [];
      this._blobUrls.push(blobUrl);
      return blobUrl;
    } catch (e) { console.error('[Wallpaper] Blob 失败:', e.message); return fileUrl; }
  }

  /* ---- 静态图片 ---- */

  _applyImage() {
    const path = this.settings.imagePath;
    if (!path) return;
    try {
      const src = this.app.vault.adapter.getResourcePath(path);
      const div = document.createElement('div');
      div.className = 'ovw-image-bg';
      div.style.backgroundImage = `url("${src}")`;
      document.body.insertBefore(div, document.body.firstChild);
    } catch (e) { console.error('[Wallpaper] 图片加载失败:', e); }
  }

  _getImageResourcePath() {
    const path = this.settings.imagePath;
    if (!path) return null;
    try {
      if (/^file:\/\/\//i.test(path)) {
        const fp = decodeURIComponent(path.replace(/^file:\/\/\//, '/').replace(/^file:\/\//, '/'));
        const fs = require('fs');
        const buffer = fs.readFileSync(fp);
        const blob = new Blob([buffer]);
        const url = URL.createObjectURL(blob);
        if (!this._blobUrls) this._blobUrls = [];
        this._blobUrls.push(url);
        return url;
      }
      return this.app.vault.adapter.getResourcePath(path);
    } catch (e) { console.error('[Wallpaper] 图片路径解析失败:', e); return null; }
  }

  /* ---- WebGL ---- */

  _applyWebGL(effectType) {
    const imageSrc = this._getImageResourcePath();
    if (!imageSrc) { console.warn('[Wallpaper] WebGL 需要底图'); return; }
    const canvas = document.createElement('canvas');
    canvas.className = 'ovw-shader-bg';
    document.body.insertBefore(canvas, document.body.firstChild);
    this._shaderEngine = new ShaderEngine(canvas, effectType, imageSrc);
    this._applyShaderParams();
  }

  /* ---- 雪花 ---- */

  _applySnow() {
    const imageSrc = this._getImageResourcePath();
    if (!imageSrc) return;
    // 先放静态底图
    const div = document.createElement('div');
    div.className = 'ovw-image-bg';
    div.style.backgroundImage = `url("${imageSrc}")`;
    document.body.insertBefore(div, document.body.firstChild);
    // 再放雪花 canvas
    const canvas = document.createElement('canvas');
    canvas.className = 'ovw-snow-bg';
    document.body.insertBefore(canvas, document.body.firstChild);
    this._snowEngine = new SnowEngine(canvas);
    this._applyShaderParams();
  }

  _applyShaderParams() {
    const intensity = (this.settings.shaderIntensity ?? 50) / 50;
    const speed = (this.settings.shaderSpeed ?? 50) / 50;
    if (this._shaderEngine) this._shaderEngine.setParams({ intensity, speed });
    if (this._snowEngine) this._snowEngine.setParams({ intensity, speed });
  }

  /* ---- 音频 ---- */

  _ensureAudioToggle() {
    const video = document.querySelector('.ovw-video-bg');
    if (!video) return;
    let btn = document.querySelector('.ovw-audio-toggle');
    if (!btn) {
      btn = document.createElement('button');
      btn.className = 'ovw-audio-toggle';
      btn.setAttribute('aria-label', '切换音频');
      btn.innerHTML = this._getAudioIcon(video.muted);
      btn.addEventListener('click', () => {
        video.muted = !video.muted;
        this.settings.videoMuted = video.muted;
        this.saveSettings();
        btn.innerHTML = this._getAudioIcon(video.muted);
      });
      document.body.appendChild(btn);
    } else { btn.innerHTML = this._getAudioIcon(video.muted); }
  }

  _getAudioIcon(muted) {
    return muted
      ? `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`
      : `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`;
  }

  _syncAudioToggle() {
    const video = document.querySelector('.ovw-video-bg');
    if (video) {
      video.muted = this.settings.videoMuted !== false;
      const btn = document.querySelector('.ovw-audio-toggle');
      if (btn) btn.innerHTML = this._getAudioIcon(video.muted);
    }
  }

  /* ---- 火花 ---- */

  _ensureSpark() {
    if (!this.settings.sparkEnabled) { this._removeSpark(); return; }
    let canvas = document.querySelector('.ovw-click-spark-bg');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'ovw-click-spark-bg';
      document.body.appendChild(canvas);
      this._clickSparkEngine = new ClickSparkEngine(canvas);
    }
  }

  _removeSpark() {
    if (this._clickSparkEngine) { this._clickSparkEngine.destroy(); this._clickSparkEngine = null; }
    const c = document.querySelector('.ovw-click-spark-bg');
    if (c) c.remove();
  }
}

module.exports = VideoWallpaperPlugin;
