/**
 * /dev/annotator — Template corner-clicking tool for FrameLab's
 * template-mockup pivot (June 2026).
 *
 * Non-technical workflow:
 *   1. Drop or pick a template image (PNG / JPG)
 *   2. Click the 4 corners of the frame opening in order:
 *        TOP-LEFT → TOP-RIGHT → BOTTOM-RIGHT → BOTTOM-LEFT
 *   3. Fill in name + style + recommended mat colour
 *   4. Tap "Download JSON" — the .json file pairs with your image
 *
 * Web-only. The page uses raw DOM via dangerouslySetInnerHTML so it
 * works on any device the reviewer opens it on, and so the full
 * canvas + click-coordinate maths stay in one self-contained blob.
 *
 * Removable once all 10 templates are annotated.
 */
import React from "react";
import { Platform, View, Text, StyleSheet } from "react-native";

export default function AnnotatorRoute() {
  if (Platform.OS !== "web") {
    return (
      <View style={styles.fallback}>
        <Text style={styles.fallbackTxt}>
          Open this URL in a desktop browser to use the annotator.
        </Text>
      </View>
    );
  }
  return (
    <div
      style={{ width: "100%", height: "100vh" } as any}
      dangerouslySetInnerHTML={{ __html: ANNOTATOR_HTML }}
    />
  );
}

const styles = StyleSheet.create({
  fallback: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: "#0A0A0A" },
  fallbackTxt: { color: "#C4A265", fontSize: 14, textAlign: "center" },
});

const ANNOTATOR_HTML = `
<style>
  :root {
    --bg: #0A0A0A;
    --bg-elev: #161616;
    --ink: #ECE7DC;
    --ink-soft: #8A8579;
    --ink-muted: #57544D;
    --gold: #C4A265;
    --border: rgba(255,255,255,0.08);
    --danger: #E36B5C;
  }
  * { box-sizing: border-box; }
  body, html { margin: 0; padding: 0; background: var(--bg); color: var(--ink); font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif; }
  .wrap { display: grid; grid-template-columns: 1fr 360px; gap: 24px; padding: 24px; min-height: 100vh; }
  @media (max-width: 900px) { .wrap { grid-template-columns: 1fr; } }
  h1 { font-size: 22px; letter-spacing: 0.5px; margin: 0 0 6px 0; font-weight: 400; }
  .eyebrow { color: var(--gold); font-size: 10px; letter-spacing: 3px; margin-bottom: 8px; text-transform: uppercase; }
  .body { color: var(--ink-soft); font-size: 12px; line-height: 1.6; margin: 0 0 18px 0; }
  .canvas-stage {
    background: var(--bg-elev);
    border: 1px solid var(--border);
    border-radius: 10px;
    min-height: 500px;
    position: relative;
    overflow: hidden;
    display: flex; align-items: center; justify-content: center;
  }
  .canvas-stage.empty::before {
    content: "Drop an image here, or click to pick one";
    color: var(--ink-muted);
    font-size: 13px;
    letter-spacing: 1px;
    pointer-events: none;
  }
  canvas { display: block; max-width: 100%; max-height: 80vh; cursor: crosshair; }
  .panel {
    background: var(--bg-elev);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 18px;
    align-self: start;
  }
  .panel h2 { font-size: 11px; letter-spacing: 2.5px; color: var(--gold); margin: 0 0 14px 0; text-transform: uppercase; }
  .step { display: flex; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--border); align-items: center; }
  .step:last-child { border-bottom: none; }
  .step-num { width: 22px; height: 22px; border-radius: 11px; background: rgba(196,162,101,0.15); border: 1px solid var(--gold); color: var(--gold); font-size: 11px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .step-num.done { background: var(--gold); color: #0a0a0a; }
  .step-label { font-size: 12px; color: var(--ink-soft); flex: 1; }
  .step-label.active { color: var(--ink); font-weight: 500; }
  .step-coord { font-size: 10px; color: var(--ink-muted); font-family: ui-monospace, monospace; }
  .field { margin-bottom: 12px; }
  .field label { display: block; font-size: 10px; letter-spacing: 1.8px; color: var(--ink-soft); margin-bottom: 6px; text-transform: uppercase; }
  .field input, .field select {
    width: 100%;
    background: #0A0A0A;
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 9px 11px;
    color: var(--ink);
    font-size: 13px;
    font-family: inherit;
  }
  .field input:focus, .field select:focus { outline: none; border-color: var(--gold); }
  .row { display: flex; gap: 8px; }
  .row .field { flex: 1; }
  .btn {
    width: 100%;
    padding: 12px;
    border-radius: 8px;
    border: none;
    font-size: 11px;
    letter-spacing: 2px;
    cursor: pointer;
    font-weight: 600;
    text-transform: uppercase;
    transition: opacity 0.15s;
  }
  .btn-primary { background: var(--gold); color: #0a0a0a; }
  .btn-primary:disabled { opacity: 0.35; cursor: not-allowed; }
  .btn-ghost { background: transparent; color: var(--ink-soft); border: 1px solid var(--border); margin-top: 8px; }
  .btn-danger { background: transparent; color: var(--danger); border: 1px solid var(--danger); margin-top: 8px; }
  .preview {
    margin-top: 16px;
    background: #050505;
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 10px;
    font-family: ui-monospace, monospace;
    font-size: 10px;
    color: var(--ink-soft);
    max-height: 180px;
    overflow: auto;
    white-space: pre;
  }
  .swatch { display: inline-block; width: 12px; height: 12px; border-radius: 2px; border: 1px solid var(--border); vertical-align: middle; margin-right: 6px; }
  .mat-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; margin-top: 6px; }
  .mat-swatch { width: 100%; min-height: 36px; aspect-ratio: 1; border-radius: 4px; border: 2px solid rgba(255,255,255,0.08); cursor: pointer; transition: border-color 0.15s; }
  .mat-swatch:hover { border-color: rgba(196,162,101,0.5); }
  .mat-swatch.sel { border-color: var(--gold); box-shadow: 0 0 0 1px rgba(196,162,101,0.4); }
  .help { color: var(--ink-muted); font-size: 10px; font-style: italic; margin-top: 6px; }
</style>

<div class="wrap">
  <div>
    <div class="eyebrow">FrameLab · Template Annotator</div>
    <h1>Mark the 4 corners of the frame opening</h1>
    <p class="body">
      Click TOP-LEFT, then TOP-RIGHT, then BOTTOM-RIGHT, then BOTTOM-LEFT — in that order.
      Mark the inside of the frame (where the artwork would actually sit), NOT the outer wood edge.
      You can re-click to nudge a point; tap "Reset corners" to start over.
    </p>
    <input type="file" id="file" accept="image/*" style="display:none">
    <div id="stage" class="canvas-stage empty" onclick="document.getElementById('file').click()">
      <canvas id="cv"></canvas>
    </div>
  </div>

  <div class="panel">
    <h2>Corners</h2>
    <div id="steps">
      <div class="step"><div class="step-num" data-i="0">1</div><div class="step-label active" data-i="0">Top-left</div><div class="step-coord" data-i="0"></div></div>
      <div class="step"><div class="step-num" data-i="1">2</div><div class="step-label" data-i="1">Top-right</div><div class="step-coord" data-i="1"></div></div>
      <div class="step"><div class="step-num" data-i="2">3</div><div class="step-label" data-i="2">Bottom-right</div><div class="step-coord" data-i="2"></div></div>
      <div class="step"><div class="step-num" data-i="3">4</div><div class="step-label" data-i="3">Bottom-left</div><div class="step-coord" data-i="3"></div></div>
    </div>
    <button class="btn btn-ghost" onclick="resetCorners()">Reset corners</button>

    <h2 style="margin-top:24px">Template metadata</h2>
    <div class="field">
      <label>Template ID</label>
      <input id="m-id" placeholder="modern-living-01" />
    </div>
    <div class="field">
      <label>Display name</label>
      <input id="m-name" placeholder="Modern Living Room" />
    </div>
    <div class="field">
      <label>Style tag</label>
      <select id="m-style">
        <option value="modern">Modern</option>
        <option value="scandinavian">Scandinavian</option>
        <option value="traditional">Traditional</option>
        <option value="industrial">Industrial</option>
        <option value="bohemian">Bohemian</option>
        <option value="gallery">Gallery</option>
        <option value="bedroom">Bedroom</option>
        <option value="office">Office</option>
      </select>
    </div>
    <div class="field">
      <label>Recommended mat colour</label>
      <div class="mat-grid" id="mat-grid"></div>
      <p class="help" id="m-mat-name">#F4EFE6 · Warm Cream</p>
    </div>

    <button class="btn btn-primary" id="download" disabled onclick="downloadJSON()">Download JSON</button>
    <button class="btn btn-ghost" onclick="copyJSON()">Copy JSON to clipboard</button>

    <div class="preview" id="preview">{ Pick an image to begin }</div>
  </div>
</div>

<script>
  // ── State ───────────────────────────────────────────────────────
  const MAT_OPTIONS = [
    { hex: '#F4EFE6', name: 'Warm Cream' },
    { hex: '#FFFFFF', name: 'Pure White' },
    { hex: '#E8E2D4', name: 'Linen' },
    { hex: '#0A0A0A', name: 'Black' },
    { hex: '#1F1F1F', name: 'Charcoal' },
    { hex: '#D5C9B0', name: 'Sand' },
  ];
  let img = null;
  let imgNaturalW = 0, imgNaturalH = 0;
  let corners = []; // array of [x_natural, y_natural]
  let nextIdx = 0;
  let matColor = MAT_OPTIONS[0].hex;
  let matName = MAT_OPTIONS[0].name;

  const fileInput = document.getElementById('file');
  const stage = document.getElementById('stage');
  const cv = document.getElementById('cv');
  const ctx = cv.getContext('2d');
  const dlBtn = document.getElementById('download');
  const previewEl = document.getElementById('preview');

  // ── Mat swatches ────────────────────────────────────────────────
  const matGrid = document.getElementById('mat-grid');
  MAT_OPTIONS.forEach((m, i) => {
    const sw = document.createElement('div');
    sw.className = 'mat-swatch' + (i === 0 ? ' sel' : '');
    sw.style.background = m.hex;
    sw.dataset.hex = m.hex;
    sw.dataset.name = m.name;
    sw.onclick = () => {
      document.querySelectorAll('.mat-swatch').forEach(s => s.classList.remove('sel'));
      sw.classList.add('sel');
      matColor = m.hex;
      matName = m.name;
      document.getElementById('m-mat-name').textContent = m.hex + ' · ' + m.name;
      refreshPreview();
    };
    matGrid.appendChild(sw);
  });

  // ── Drop + file handlers ────────────────────────────────────────
  ;['dragover','dragenter'].forEach(ev =>
    stage.addEventListener(ev, e => { e.preventDefault(); stage.style.borderColor = '#C4A265'; })
  );
  ;['dragleave','drop'].forEach(ev =>
    stage.addEventListener(ev, e => { e.preventDefault(); stage.style.borderColor = ''; })
  );
  stage.addEventListener('drop', e => {
    e.preventDefault();
    if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', e => { if (e.target.files[0]) loadFile(e.target.files[0]); });

  function loadFile(file) {
    const reader = new FileReader();
    reader.onload = ev => {
      const im = new Image();
      im.onload = () => {
        img = im;
        imgNaturalW = im.naturalWidth;
        imgNaturalH = im.naturalHeight;
        // Suggest an ID from filename
        if (!document.getElementById('m-id').value) {
          const base = file.name.replace(/\\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g,'-');
          document.getElementById('m-id').value = base;
        }
        resetCorners();
        fitCanvas();
        refreshPreview();
        stage.classList.remove('empty');
      };
      im.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  function fitCanvas() {
    if (!img) return;
    const maxW = stage.clientWidth - 24;
    const maxH = window.innerHeight * 0.78;
    let w = imgNaturalW, h = imgNaturalH;
    const k = Math.min(maxW / w, maxH / h, 1);
    cv.width = Math.round(w * k);
    cv.height = Math.round(h * k);
    cv.style.width = cv.width + 'px';
    cv.style.height = cv.height + 'px';
    draw();
  }
  window.addEventListener('resize', fitCanvas);

  // ── Canvas click → corner mark ──────────────────────────────────
  cv.addEventListener('click', e => {
    if (!img) return;
    const rect = cv.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (imgNaturalW / cv.width);
    const y = (e.clientY - rect.top)  * (imgNaturalH / cv.height);
    if (nextIdx < 4) {
      corners[nextIdx] = [Math.round(x), Math.round(y)];
      nextIdx++;
    } else {
      // After 4, clicking nudges the nearest corner
      let bestI = 0, bestD = Infinity;
      for (let i = 0; i < 4; i++) {
        const dx = corners[i][0] - x, dy = corners[i][1] - y;
        const d2 = dx*dx + dy*dy;
        if (d2 < bestD) { bestD = d2; bestI = i; }
      }
      corners[bestI] = [Math.round(x), Math.round(y)];
    }
    updateSteps();
    refreshPreview();
    draw();
  });

  function resetCorners() {
    corners = [];
    nextIdx = 0;
    updateSteps();
    refreshPreview();
    draw();
  }

  function updateSteps() {
    for (let i = 0; i < 4; i++) {
      const numEl = document.querySelector('.step-num[data-i="'+i+'"]');
      const labEl = document.querySelector('.step-label[data-i="'+i+'"]');
      const coordEl = document.querySelector('.step-coord[data-i="'+i+'"]');
      const done = i < corners.length;
      numEl.classList.toggle('done', done);
      labEl.classList.toggle('active', i === nextIdx);
      coordEl.textContent = done ? '[' + corners[i][0] + ', ' + corners[i][1] + ']' : '';
    }
    dlBtn.disabled = corners.length < 4;
  }

  // ── Render canvas + overlay corner pins + connecting polygon ───
  function draw() {
    if (!img) return;
    ctx.clearRect(0,0,cv.width,cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    // polygon
    if (corners.length >= 2) {
      ctx.beginPath();
      const px = (x) => x * (cv.width / imgNaturalW);
      const py = (y) => y * (cv.height / imgNaturalH);
      ctx.moveTo(px(corners[0][0]), py(corners[0][1]));
      for (let i = 1; i < corners.length; i++) ctx.lineTo(px(corners[i][0]), py(corners[i][1]));
      if (corners.length === 4) ctx.closePath();
      ctx.strokeStyle = '#C4A265';
      ctx.lineWidth = 2;
      ctx.stroke();
      if (corners.length === 4) {
        ctx.fillStyle = 'rgba(196,162,101,0.18)';
        ctx.fill();
      }
    }
    // pins + numbers
    const labels = ['TL','TR','BR','BL'];
    corners.forEach((c, i) => {
      const px = c[0] * (cv.width / imgNaturalW);
      const py = c[1] * (cv.height / imgNaturalH);
      ctx.beginPath();
      ctx.arc(px, py, 8, 0, Math.PI*2);
      ctx.fillStyle = '#C4A265';
      ctx.fill();
      ctx.strokeStyle = '#0a0a0a';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#0a0a0a';
      ctx.font = 'bold 10px -apple-system';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labels[i], px, py);
    });
  }

  // ── Metadata + JSON ─────────────────────────────────────────────
  function buildJSON() {
    const idEl = document.getElementById('m-id');
    const nameEl = document.getElementById('m-name');
    const styleEl = document.getElementById('m-style');
    const obj = {
      id: idEl.value || 'untitled-template',
      name: nameEl.value || 'Untitled Template',
      style: styleEl.value,
      imageWidth: imgNaturalW,
      imageHeight: imgNaturalH,
      frameOpening: corners.length === 4 ? {
        topLeft:     corners[0],
        topRight:    corners[1],
        bottomRight: corners[2],
        bottomLeft:  corners[3]
      } : null,
      matColorRecommended: matColor,
      matColorRecommendedName: matName,
    };
    return obj;
  }
  function refreshPreview() {
    previewEl.textContent = JSON.stringify(buildJSON(), null, 2);
  }
  ['m-id','m-name','m-style'].forEach(id => document.getElementById(id).addEventListener('input', refreshPreview));

  function downloadJSON() {
    const obj = buildJSON();
    if (!obj.frameOpening) { alert('Click all 4 corners first.'); return; }
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = obj.id + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
  function copyJSON() {
    navigator.clipboard.writeText(JSON.stringify(buildJSON(), null, 2));
    alert('Copied. Paste into your editor or send to me.');
  }
  window.downloadJSON = downloadJSON;
  window.copyJSON = copyJSON;
  window.resetCorners = resetCorners;

  refreshPreview();
</script>
`;
