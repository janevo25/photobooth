/* ============================================================
   script.js — Photobooth
   ============================================================ */


/* ── STATE ──────────────────────────────────────────────────────
   Single source of truth for the whole app.
   images[]     — Array<ImageBitmap> at native capture resolution
   filter       — 'color' | 'bw'
   frame        — 'pink' | 'black' | 'cream'
   cameraStream — active MediaStream (null when camera is off)
   capturing    — true while the 4-shot sequence is running
──────────────────────────────────────────────────────────────── */
const state = {
    images:        [],
    filter:        'color',
    frame:         'pink',
    mode:          null,       // 'photo' | 'upload'
    cameraStream:  null,
    totalCaptures: 4,
    capturing:     false,
};


/* ── NAVIGATION ─────────────────────────────────────────────────
   Fades out the current active screen, then fades the target in.
──────────────────────────────────────────────────────────────── */
function goTo(id) {
    const cur = document.querySelector('.screen.active');
    if (cur) {
        cur.classList.add('exit');
        setTimeout(() => cur.classList.remove('active', 'exit'), 300);
    }
    setTimeout(() => document.getElementById(id).classList.add('active'), 150);
}


/* ── MODE SELECTION ─────────────────────────────────────────────
   Called when the user clicks "Take Photos" or "Upload Photos".
──────────────────────────────────────────────────────────────── */
function selectMode(mode) {
    state.mode = mode;
    document.getElementById('modeGrid').style.display = 'none';

    if (mode === 'photo') {
        document.getElementById('cameraUI').style.display = 'block';
        startCamera();
    }
    if (mode === 'upload') {
        document.getElementById('uploadUI').style.display = 'block';
    }
}

/* Reset back to the mode-selector tiles */
function resetMode() {
    stopCamera();
    state.images    = [];
    state.capturing = false;

    ['cameraUI', 'uploadUI'].forEach(id =>
        document.getElementById(id).style.display = 'none'
    );
    document.getElementById('modeGrid').style.display     = 'grid';
    document.getElementById('cameraThumbStrip').innerHTML = '';
    document.getElementById('uploadThumbStrip').innerHTML = '';
    document.getElementById('btnToStyle').disabled        = true;
    document.getElementById('camErrBox').style.display    = 'none';
    document.getElementById('cameraStatus').textContent   = '';
    document.getElementById('uploadStatus').textContent   = '';
}

function stopCamera() {
    if (state.cameraStream) {
        state.cameraStream.getTracks().forEach(t => t.stop());
        state.cameraStream = null;
    }
}


/* ── CAMERA STARTUP ─────────────────────────────────────────────
   Tries three progressively looser constraint sets so that
   devices which reject the ideal-resolution request still work.
   Shows a descriptive error box if all attempts fail.
──────────────────────────────────────────────────────────────── */
async function startCamera() {
    const statusEl = document.getElementById('cameraStatus');
    const errBox   = document.getElementById('camErrBox');
    const errMsg   = document.getElementById('camErrMsg');
    errBox.style.display = 'none';
    statusEl.textContent = 'Starting camera…';

    const attempts = [
        { video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
        { video: { facingMode: 'user' }, audio: false },
        { video: true, audio: false },
    ];

    let stream  = null;
    let lastErr = null;

    for (const constraints of attempts) {
        try {
            stream = await navigator.mediaDevices.getUserMedia(constraints);
            break;
        } catch (e) {
            lastErr = e;
            /* NotAllowedError = user/system denied — retrying won't help */
            if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') break;
        }
    }

    if (!stream) {
        let msg = lastErr?.message || 'Unknown error.';
        if (lastErr?.name === 'NotAllowedError' || lastErr?.name === 'PermissionDeniedError') {
            msg = 'Permission was denied by the browser or operating system.';
        } else if (lastErr?.name === 'NotFoundError') {
            msg = 'No camera device was found on this machine.';
        } else if (lastErr?.name === 'NotReadableError') {
            msg = 'The camera is already in use by another application.';
        } else if (location.protocol === 'file:') {
            msg = 'Camera requires a secure context (HTTPS or localhost). '
                + 'You opened this file directly via file://.';
        }
        errMsg.textContent   = msg;
        errBox.style.display = 'block';
        statusEl.textContent = '';
        return;
    }

    state.cameraStream = stream;
    const vid = document.getElementById('video');
    vid.srcObject = stream;
    await vid.play().catch(() => {});
    statusEl.textContent = "Camera ready — press capture when you're set.";
}


/* ── PHOTO CAPTURE SEQUENCE ─────────────────────────────────────
   Runs a 3-second countdown before each of the 4 shots.
   Each frame is grabbed at the camera's native resolution and
   stored as an ImageBitmap (lossless, no JPEG recompression).
──────────────────────────────────────────────────────────────── */
async function startPhotoCapture() {
    if (state.capturing || !state.cameraStream) return;
    state.capturing = true;
    state.images    = [];

    /* Seed placeholder thumbnail slots */
    const strip = document.getElementById('cameraThumbStrip');
    strip.innerHTML = '';
    for (let i = 0; i < state.totalCaptures; i++) {
        const ph = document.createElement('img');
        /* 1×1 transparent GIF — smallest valid inline image */
        ph.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
        ph.classList.add('placeholder');
        strip.appendChild(ph);
    }

    document.getElementById('btnCapture').disabled = true;
    document.getElementById('btnToStyle').disabled = true;

    for (let i = 0; i < state.totalCaptures; i++) {
        await runCountdown('countdown', 3);
        await grabFrame(i);
    }

    state.capturing = false;
    document.getElementById('btnCapture').disabled = false;
    document.getElementById('cameraStatus').textContent = '✓ All 4 photos captured!';
    document.getElementById('btnToStyle').disabled = false;
    stopCamera(); /* free the camera as soon as we're done */
}

/* Animated countdown inside the camera preview */
function runCountdown(elId, seconds) {
    return new Promise(resolve => {
        const el = document.getElementById(elId);
        let t = seconds;
        el.textContent  = t;
        el.style.opacity = '1';

        const iv = setInterval(() => {
            t--;
            if (t <= 0) {
                clearInterval(iv);
                el.style.opacity = '0';
                el.textContent   = '';
                resolve();
            } else {
                el.textContent    = t;
                el.style.fontSize = '6rem';               // pulse up
                setTimeout(() => { el.style.fontSize = '5rem'; }, 100); // spring back
            }
        }, 1000);
    });
}

/* Capture one frame from the live <video> at native resolution */
async function grabFrame(index) {
    flash();

    const vid = document.getElementById('video');
    const nW  = vid.videoWidth  || 1280;
    const nH  = vid.videoHeight || 720;

    /* Full-resolution canvas — no downscaling at this stage */
    const cvs = document.createElement('canvas');
    cvs.width  = nW;
    cvs.height = nH;
    const ctx  = cvs.getContext('2d');

    /* Mirror horizontally so the captured frame matches the mirrored preview */
    ctx.translate(nW, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(vid, 0, 0, nW, nH);

    /* Store as ImageBitmap — zero compression, no quality loss */
    state.images[index] = await createImageBitmap(cvs);

    /* Tiny JPEG thumbnail for the UI strip only (not used in the final output) */
    const tc = document.createElement('canvas');
    tc.width = tc.height = 160;
    tc.getContext('2d').drawImage(cvs, 0, 0, 160, 160);

    const thumbs = document.getElementById('cameraThumbStrip').querySelectorAll('img');
    if (thumbs[index]) {
        thumbs[index].src = tc.toDataURL('image/jpeg', .75);
        thumbs[index].classList.remove('placeholder');
        thumbs[index].classList.add('captured');
    }

    document.getElementById('cameraStatus').textContent =
        `Shot ${index + 1} of ${state.totalCaptures} ✓`;

    return new Promise(r => setTimeout(r, 500));
}

/* White-flash shutter effect */
function flash() {
    const el = document.getElementById('flashOverlay');
    el.style.opacity = '.92';
    setTimeout(() => { el.style.opacity = '0'; }, 120);
}


/* ── UPLOAD ──────────────────────────────────────────────────────
   Reads up to 4 files via FileReader, stores each as an
   ImageBitmap at its original (native) resolution.
──────────────────────────────────────────────────────────────── */
function handleUpload(event) {
    const files = Array.from(event.target.files).slice(0, 4);
    if (!files.length) return;

    state.images = [];
    const strip  = document.getElementById('uploadThumbStrip');
    const status = document.getElementById('uploadStatus');
    strip.innerHTML           = '';
    status.textContent        = 'Loading…';
    document.getElementById('btnToStyle').disabled = true;

    let loaded = 0;
    files.forEach((file, i) => {
        const reader = new FileReader();
        reader.onload = async e => {
            const img = new Image();
            img.onload = async () => {
                /* Store at native resolution — no resize at upload time */
                state.images[i] = await createImageBitmap(img);
                loaded++;

                /* Thumbnail for the UI strip */
                const th = document.createElement('img');
                th.src = e.target.result;
                th.classList.add('captured');
                strip.appendChild(th);

                if (loaded === files.length) {
                    state.images  = state.images.filter(Boolean);
                    status.textContent = `${state.images.length} photo${state.images.length > 1 ? 's' : ''} loaded ✓`;
                    document.getElementById('btnToStyle').disabled = false;
                }
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
}


/* ── STYLE SELECTION ────────────────────────────────────────── */
function selectFilter(el, val) {
    document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
    el.classList.add('active');
    state.filter = val;
}
function selectFrame(el, val) {
    document.querySelectorAll('.frame-swatch').forEach(s => s.classList.remove('active'));
    el.classList.add('active');
    state.frame = val;
}


/* ── STRIP PROCESSING ────────────────────────────────────────────
   Builds the final canvas at 300 DPI print resolution.

   STRIP SPEC
   ──────────
   Size       : 2 × 6 inches  →  600 × 1800 px  (at 300 DPI)
   Frames     : always exactly 4
   Frame size : FRAME_W = 450 px (1.5 in), FRAME_H ≈ 412 px
   Side pad   : 75 px each side  (0.25 in)
   Gaps       : 14 px between frames
   Bottom pad : 58 px  (date label area)

   PHOTO FITTING — "cover" (centre crop)
   ──────────────
   scale = max(FRAME_W / imgW, FRAME_H / imgH)
   The image fills the frame completely — no letterbox bars ever.
   The centre of the image is used; edges are cropped as needed.
   No distortion.

   If fewer than 4 images are supplied, the last one repeats.
──────────────────────────────────────────────────────────────── */
const FRAME_COLORS = {
    pink:  { bg: '#f2d0d0', text: '#3d2020' },
    black: { bg: '#1a1212', text: '#f0e8e8' },
    cream: { bg: '#faf6f0', text: '#3d2020' },
};

async function processStrip() {
    const btn    = document.getElementById('btnProcess');
    const bar    = document.getElementById('progressBar');
    const fill   = document.getElementById('progressFill');
    const status = document.getElementById('processStatus');

    btn.disabled      = true;
    bar.style.display = 'block';

    const images = state.images.filter(Boolean);
    if (!images.length) {
        status.textContent = '⚠ No images found.';
        btn.disabled = false;
        return;
    }

    const fc = FRAME_COLORS[state.frame];

    /* ── Dimensions (px @ 300 DPI) ─────────────────────────────── */
    const STRIP_W  = 600;
    const STRIP_H  = 1800;
    const N        = 4;          // always 4 frames
    const PAD_SIDE = 75;         // 0.25 in each side
    const PAD_TOP  = 50;
    const PAD_BOT  = 58;
    const GAP      = 14;         // gap between frames
    const FRAME_W  = STRIP_W - PAD_SIDE * 2;                          // 450 px
    const FRAME_H  = Math.floor(
        (STRIP_H - PAD_TOP - PAD_BOT - (N - 1) * GAP) / N              // ≈ 412 px
    );

    /* ── Canvas setup ───────────────────────────────────────────── */
    const canvas  = document.getElementById('outputCanvas');
    canvas.width  = STRIP_W;
    canvas.height = STRIP_H;
    /* Display at 40% so the 1800px-tall strip fits on screen.
       The downloaded PNG is still the full 600×1800. */
    canvas.style.width  = Math.round(STRIP_W  * 0.4) + 'px';
    canvas.style.height = Math.round(STRIP_H  * 0.4) + 'px';

    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    /* ── Background ─────────────────────────────────────────────── */
    status.textContent = 'Drawing frame…';
    fill.style.width   = '8%';
    await tick();

    ctx.fillStyle = fc.bg;
    ctx.fillRect(0, 0, STRIP_W, STRIP_H);

    /* ── 4 photo frames ─────────────────────────────────────────── */
    for (let i = 0; i < N; i++) {
        const fx = PAD_SIDE;
        const fy = PAD_TOP + i * (FRAME_H + GAP);

        /* Repeat the last image when fewer than 4 were provided */
        const img = images[Math.min(i, images.length - 1)];

        /* ── Cover (crop to fill) — photo fills every pixel of the frame,
           centred crop, no letterbox bars, no distortion.
           scale = max so the shorter axis fills the frame exactly;
           the longer axis overflows and is clipped by canvas bounds. */
        const scale = Math.max(FRAME_W / img.width, FRAME_H / img.height);
        const drawW = Math.round(img.width  * scale);
        const drawH = Math.round(img.height * scale);
        const offX  = Math.round((FRAME_W - drawW) / 2);   // negative = crop sides
        const offY  = Math.round((FRAME_H - drawH) / 2);   // negative = crop top/bottom

        /* Off-screen canvas at frame size — overflow is auto-clipped */
        const tmpCvs = document.createElement('canvas');
        tmpCvs.width  = FRAME_W;
        tmpCvs.height = FRAME_H;
        const tmpCtx  = tmpCvs.getContext('2d');
        tmpCtx.imageSmoothingEnabled = true;
        tmpCtx.imageSmoothingQuality = 'high';

        /* Draw cover-cropped image — no fill, no empty space possible */
        tmpCtx.drawImage(img, offX, offY, drawW, drawH);

        applyFilter(tmpCtx, FRAME_W, FRAME_H, state.filter);

        /* Blit onto strip — plain rect, NO border-radius */
        ctx.drawImage(tmpCvs, fx, fy);

        fill.style.width   = `${8 + ((i + 1) / N) * 80}%`;
        status.textContent = `Processing photo ${i + 1} of ${N}…`;
        await tick();
    }

    /* ── Date / watermark ───────────────────────────────────────── */
    const labelY = PAD_TOP + N * (FRAME_H + GAP) - GAP;
    ctx.textAlign   = 'center';
    ctx.fillStyle   = fc.text;
    ctx.globalAlpha = .5;
    ctx.font        = '500 14px "Inter", sans-serif';
    ctx.fillText(formatDate(), STRIP_W / 2, labelY + 22);
    ctx.globalAlpha = .32;
    ctx.font        = 'italic 13px "Playfair Display", serif';
    ctx.fillText('♡ photobooth memories ♡', STRIP_W / 2, labelY + 40);
    ctx.globalAlpha = 1;

    fill.style.width   = '100%';
    status.textContent = 'Strip ready!';
    await tick(300);

    btn.disabled = false;
    goTo('screenOutput');
}


/* ── PIXEL FILTERS ──────────────────────────────────────────────
   Operates directly on ImageData pixels.

   'bw'    — weighted-luminance grayscale + mild contrast boost
   'color' — warm grade: slight red lift, blue dampen,
             brightness nudge, saturation boost
──────────────────────────────────────────────────────────────── */
function applyFilter(ctx, w, h, filter) {
    const id = ctx.getImageData(0, 0, w, h);
    const d  = id.data;

    for (let i = 0; i < d.length; i += 4) {
        let r = d[i], g = d[i + 1], b = d[i + 2];

        if (filter === 'bw') {
            /* Luminance grayscale → contrast stretch */
            const gray = clamp(contrast(0.299 * r + 0.587 * g + 0.114 * b, 1.18));
            d[i] = d[i + 1] = d[i + 2] = gray;

        } else {
            /* Warm color grade */
            r = r * 1.07 + 7;   // lift red channel
            g = g * 1.02 + 2;   // gentle green lift
            b = b * 0.90;        // dampen blue (adds warmth)
            r *= 1.04; g *= 1.04; b *= 1.04;  // global brightness nudge

            /* Saturation boost via luminance anchor */
            const avg = (r + g + b) / 3;
            const sat = 1.12;
            r = avg + (r - avg) * sat;
            g = avg + (g - avg) * sat;
            b = avg + (b - avg) * sat;

            d[i]     = clamp(r);
            d[i + 1] = clamp(g);
            d[i + 2] = clamp(b);
        }
    }
    ctx.putImageData(id, 0, 0);
}

function contrast(v, f) { return (v - 128) * f + 128; }
function clamp(v)       { return Math.max(0, Math.min(255, Math.round(v))); }


/* ── UTILITIES ──────────────────────────────────────────────── */
/* Yield to the browser between heavy operations so the progress
   bar and status text actually re-render before the next frame. */
function tick(ms = 0) { return new Promise(r => setTimeout(r, ms)); }

function formatDate() {
    return new Date().toLocaleDateString('en-US', {
        month: 'long', day: 'numeric', year: 'numeric',
    });
}


/* ── DOWNLOAD ───────────────────────────────────────────────────
   Exports the canvas at its full internal resolution (600×1800).
   The CSS display size doesn't affect the downloaded file.
──────────────────────────────────────────────────────────────── */
function downloadStrip() {
    const link    = document.createElement('a');
    link.download = `photobooth-${Date.now()}.png`;
    link.href     = document.getElementById('outputCanvas').toDataURL('image/png');
    link.click();
}


/* ── START OVER ─────────────────────────────────────────────────
   Resets every piece of state and UI back to the landing screen.
──────────────────────────────────────────────────────────────── */
function startOver() {
    stopCamera();
    state.images    = [];
    state.filter    = 'color';
    state.frame     = 'pink';
    state.capturing = false;

    ['cameraUI', 'uploadUI'].forEach(id =>
        document.getElementById(id).style.display = 'none'
    );
    document.getElementById('modeGrid').style.display     = 'grid';
    document.getElementById('cameraThumbStrip').innerHTML = '';
    document.getElementById('uploadThumbStrip').innerHTML = '';
    document.getElementById('btnToStyle').disabled        = true;
    document.getElementById('progressBar').style.display  = 'none';
    document.getElementById('progressFill').style.width   = '0%';
    document.getElementById('processStatus').textContent  = 'Hit develop to begin.';
    document.getElementById('btnProcess').disabled        = false;
    document.getElementById('camErrBox').style.display    = 'none';
    document.getElementById('cameraStatus').textContent   = '';
    document.getElementById('uploadStatus').textContent   = '';

    /* Reset style pickers to their defaults */
    document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
    document.querySelector('[data-filter="color"]').classList.add('active');
    document.querySelectorAll('.frame-swatch').forEach(s => s.classList.remove('active'));
    document.querySelector('[data-frame="pink"]').classList.add('active');

    goTo('screenLanding');
}