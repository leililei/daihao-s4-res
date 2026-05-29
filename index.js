const BGCOLOR_DARK = [0.17, 0.26, 0.44, 1];
const BGCOLOR_LIGHT = [1, 1, 1, 1];
const INDEX_URL = "index.json";

/** @type {HTMLCanvasElement} */
let canvas = document.getElementById("canvas-spine");
let animationSelect = document.getElementById("animation-select");
let skinSelect = document.getElementById("skin-select");
let loadingText = document.getElementById("loading-text");
let modelListEl = document.getElementById("model-list");

let context = null;
let shader = null;
let batcher = null;
let renderer = null;
let mvp = new spine.webgl.Matrix4();

/** @type {Object<string, {name: string, skel: string, atlas: string}>} */
let models = {};

let assetManager = null;
let currentModelName = null;
let spineObj = null;
let lastFrameTime = Date.now() / 1000;
let loadTask = null;

let mvpScale = 1;
let mvpTranslationX = 0;
let mvpTranslationY = 0;
let mvpX = 0;
let mvpY = 0;
let mvpW = 1;
let mvpH = 1;

let dragSrc = null;
let pinchDistance = null;
let playMode = "dynamic";

function calculateBounds(skeleton) {
    skeleton.setToSetupPose();
    skeleton.updateWorldTransform();
    let offset = new spine.Vector2();
    let size = new spine.Vector2();
    skeleton.getBounds(offset, size, []);
    return { offset, size };
}

function createSpineObject(skelData, atlas, scale) {
    let binary = new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(atlas));
    binary.scale = scale || 1;

    let skeletonData = binary.readSkeletonData(skelData);
    let animationNames = skeletonData.animations.map(e => e.name);
    let skinNames = skeletonData.skins.map(e => e.name);
    let skeleton = new spine.Skeleton(skeletonData);
    if (skeletonData.skins.length > 0) {
        skeleton.setSkin(skeletonData.skins[0]);
    }
    let bounds = calculateBounds(skeleton);
    let state = new spine.AnimationState(new spine.AnimationStateData(skeleton.data));

    return { skeleton, state, bounds, animations: animationNames, skins: skinNames };
}

function resize() {
    if (!spineObj) return;

    // Sync canvas buffer size with its CSS display size, like the official examples
    let w = canvas.clientWidth;
    let h = canvas.clientHeight;
    if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        context.viewport(0, 0, w, h);
    }

    let b = spineObj.bounds;
    let centerX = b.offset.x + b.size.x / 2;
    let centerY = b.offset.y + b.size.y / 2;
    let scaleX = b.size.x / canvas.width;
    let scaleY = b.size.y / canvas.height;
    let scale = Math.max(scaleX, scaleY) * 1.2;
    if (scale < 1) scale = 1;

    mvpW = canvas.width * scale;
    mvpH = canvas.height * scale;
    mvpX = centerX - mvpW / 2;
    mvpY = centerY - mvpH / 2;

    mvp.ortho2d(mvpX, mvpY, mvpW, mvpH);
    mvpScale = 1;
    mvpTranslationX = 0;
    mvpTranslationY = 0;
}

function updateMvp() {
    let centerX = mvpX + mvpW / 2 - mvpTranslationX;
    let centerY = mvpY + mvpH / 2 - mvpTranslationY;
    let w = mvpW / mvpScale;
    let h = mvpH / mvpScale;
    let x = centerX - w / 2;
    let y = centerY - h / 2;
    mvp.ortho2d(x, y, w, h);
}

function render() {
    let now = Date.now() / 1000;
    let delta = now - lastFrameTime;
    lastFrameTime = now;

    context.clear(context.COLOR_BUFFER_BIT);

    if (spineObj) {
        if (playMode === "dynamic") {
            spineObj.state.update(delta);
        }
        spineObj.state.apply(spineObj.skeleton);
        spineObj.skeleton.updateWorldTransform();

        shader.bind();
        shader.setUniformi(spine.webgl.Shader.SAMPLER, 0);
        shader.setUniform4x4f(spine.webgl.Shader.MVP_MATRIX, mvp.values);
        batcher.begin(shader);
        renderer.draw(batcher, spineObj.skeleton);
        batcher.end();
        shader.unbind();
    }

    requestAnimationFrame(render);
}

function loadModel(name) {
    let model = models[name];
    if (!model) {
        console.error(name, "not found");
        return;
    }
    if (!context) return;

    if (assetManager) {
        assetManager.dispose();
    }
    assetManager = new spine.webgl.AssetManager(context);
    currentModelName = name;

    // Start loading assets
    assetManager.loadBinary(model.skel);
    assetManager.loadTextureAtlas(model.atlas);

    if (loadTask) {
        clearInterval(loadTask);
        loadTask = null;
    }

    loadTask = setInterval(function () {
        if (assetManager.isLoadingComplete()) {
            try {
                let skelData = assetManager.get(model.skel);
                let atlas = assetManager.get(model.atlas);

                spineObj = createSpineObject(skelData, atlas, 1);
                fitFrame();
                resize();
                setSkinList();
                setAnimationList();
                loadingText.textContent = "";
            } catch (e) {
                console.error("Failed to load", name, e);
                loadingText.textContent = "Load failed: " + name;
                spineObj = null;
            }

            clearInterval(loadTask);
            loadTask = null;
        } else {
            loadingText.textContent = "Loading " + name + " [" + assetManager.getLoaded() + "/" + assetManager.getToLoad() + "]";
        }
    }, 50);
}

function setAnimationList() {
    if (!spineObj) return;
    let names = spineObj.animations;
    animationSelect.innerHTML = "";

    names.forEach(name => {
        let opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name;
        animationSelect.appendChild(opt);
    });

    let init = names[0];
    if (names.includes("idle")) init = "idle";
    else if (names.includes("normal")) init = "normal";
    setAnimation(init);
    animationSelect.value = init;
}

function setSkinList() {
    if (!spineObj) return;
    let names = spineObj.skins;
    skinSelect.innerHTML = "";

    if (names.length === 0) {
        skinSelect.style.display = "none";
        return;
    }
    skinSelect.style.display = "";

    names.forEach(name => {
        let opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name;
        skinSelect.appendChild(opt);
    });

    skinSelect.value = names[0];
}

function setSkin(name) {
    if (!spineObj) return;
    if (spineObj.skins.includes(name)) {
        spineObj.skeleton.setSkinByName(name);
        spineObj.skeleton.setSlotsToSetupPose();
    }
}

function skinSelectChange(e) {
    setSkin(e.target.value);
}

function setAnimation(name) {
    if (!spineObj) return;
    if (spineObj.animations.includes(name)) {
        let loop = playMode === "dynamic";
        spineObj.state.setAnimation(0, name, loop);
        if (playMode === "static") {
            spineObj.state.update(0);
            spineObj.state.apply(spineObj.skeleton);
        }
    }
}

function animationSelectChange(e) {
    setAnimation(e.target.value);
}

function setBackgroundColor(color) {
    if (color === "dark") {
        context.clearColor(...BGCOLOR_DARK);
        document.querySelector('input[name="bgcolor"][value="dark"]').checked = true;
    } else {
        context.clearColor(...BGCOLOR_LIGHT);
        document.querySelector('input[name="bgcolor"][value="light"]').checked = true;
    }
}

function backgroundColorChange(e) {
    let value = document.querySelector('input[name="bgcolor"]:checked').value;
    setBackgroundColor(value);
}

function playModeChange() {
    playMode = document.querySelector('input[name="playmode"]:checked').value;
    if (!spineObj) return;
    let currentName = spineObj.state.tracks[0] ? spineObj.state.tracks[0].animation.name : null;
    if (currentName) {
        setAnimation(currentName);
        animationSelect.value = currentName;
    }
}

function canvasWheelHandler(e) {
    e.preventDefault();
    let scale = mvpScale * (1 - e.deltaY / 500);
    mvpScale = Math.max(Math.min(scale, 100), 0.1);
    updateMvp();
}

function canvasMouseDown(e) {
    if (!(e.buttons & 1)) return;
    dragSrc = { x: e.clientX, y: e.clientY };
}

function canvasMouseMove(e) {
    if (!(e.buttons & 1) || !dragSrc) return;
    let dx = e.clientX - dragSrc.x;
    let dy = -(e.clientY - dragSrc.y);
    let sx = (mvpW / canvas.clientWidth) / mvpScale;
    let sy = (mvpH / canvas.clientHeight) / mvpScale;
    mvpTranslationX += dx * sx;
    mvpTranslationY += dy * sy;
    updateMvp();
    dragSrc = { x: e.clientX, y: e.clientY };
}

function canvasMouseUp() {
    dragSrc = null;
}

function getDistance(touches) {
    let dx = touches[0].clientX - touches[1].clientX;
    let dy = touches[0].clientY - touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
}

function canvasTouchStart(e) {
    if (e.touches.length === 1) {
        dragSrc = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    } else if (e.touches.length === 2) {
        pinchDistance = getDistance(e.touches);
        dragSrc = null;
    }
}

function canvasTouchMove(e) {
    e.preventDefault();
    if (e.touches.length === 2 && pinchDistance) {
        let newDist = getDistance(e.touches);
        let scale = mvpScale * (newDist / pinchDistance);
        mvpScale = Math.max(Math.min(scale, 100), 0.1);
        updateMvp();
        pinchDistance = newDist;
    } else if (e.touches.length === 1 && dragSrc) {
        let dx = e.touches[0].clientX - dragSrc.x;
        let dy = -(e.touches[0].clientY - dragSrc.y);
        let sx = (mvpW / canvas.clientWidth) / mvpScale;
        let sy = (mvpH / canvas.clientHeight) / mvpScale;
        mvpTranslationX += dx * sx;
        mvpTranslationY += dy * sy;
        updateMvp();
        dragSrc = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
}

function canvasTouchEnd(e) {
    if (e.touches.length < 2) pinchDistance = null;
    if (e.touches.length < 1) dragSrc = null;
}

function buildModelList() {
    modelListEl.innerHTML = "";
    let names = Object.keys(models).sort();
    names.forEach(name => {
        let li = document.createElement("li");
        li.textContent = models[name].name || name;
        li.setAttribute("data-key", name);
        li.onclick = function () {
            loadModel(name);
            modelListEl.querySelectorAll("li").forEach(el => el.classList.remove("active"));
            li.classList.add("active");
        };
        modelListEl.appendChild(li);
    });
}

function fitFrame() {
    let area = document.getElementById("canvas-area");
    let frame = document.getElementById("canvas-frame");
    let aw = area.clientWidth - 20;
    let ah = area.clientHeight - 20;

    let ratio = 1;
    if (spineObj) {
        let b = spineObj.bounds;
        if (b.size.x > 0 && b.size.y > 0) {
            ratio = b.size.x / b.size.y;
        }
    }

    let w, h;
    if (aw / ah > ratio) {
        h = ah;
        w = h * ratio;
    } else {
        w = aw;
        h = w / ratio;
    }
    frame.style.width = Math.round(w) + "px";
    frame.style.height = Math.round(h) + "px";
}

function init() {
    // Create WebGL context
    let config = { alpha: false };
    context = canvas.getContext("webgl", config) || canvas.getContext("experimental-webgl", config);
    if (!context) {
        alert("WebGL not supported");
        return;
    }

    shader = spine.webgl.Shader.newTwoColoredTextured(context);
    batcher = new spine.webgl.PolygonBatcher(context);
    renderer = new spine.webgl.SkeletonRenderer(context);

    renderer.premultipliedAlpha = true;
    setBackgroundColor("light");

    fitFrame();
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    context.viewport(0, 0, canvas.width, canvas.height);
    window.addEventListener("resize", fitFrame);

    // Events - mouse
    canvas.onwheel = canvasWheelHandler;
    canvas.onmousedown = canvasMouseDown;
    canvas.onmousemove = canvasMouseMove;
    canvas.onmouseup = canvasMouseUp;
    canvas.onmouseleave = canvasMouseUp;
    // Events - touch
    canvas.ontouchstart = canvasTouchStart;
    canvas.ontouchmove = canvasTouchMove;
    canvas.ontouchend = canvasTouchEnd;
    // Controls
    skinSelect.onchange = skinSelectChange;
    animationSelect.onchange = animationSelectChange;
    document.getElementsByName("bgcolor").forEach(r => { r.onchange = backgroundColorChange; });
    document.getElementsByName("playmode").forEach(r => { r.onchange = playModeChange; });

    // Load model index
    let xhr = new XMLHttpRequest();
    xhr.open("GET", INDEX_URL, true);
    xhr.responseType = "json";
    xhr.onload = function () {
        if (xhr.status !== 200 || !Array.isArray(xhr.response)) {
            alert("Failed to load model index");
            return;
        }

        xhr.response.forEach(entry => {
            models[entry.name] = {
                name: entry.name,
                skel: entry.skel,
                atlas: entry.atlas
            };
        });

        buildModelList();

        let first = Object.keys(models).sort()[0];
        if (first) loadModel(first);
    };
    xhr.onerror = function () {
        alert("Failed to load model index");
    };
    xhr.send();

    render();
}

init();
