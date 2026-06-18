/**
 * viewer3d.js — מציג תלת־ממד
 * -----------------------------
 * מציג סצנה של חלק אחד או כמה חלקים מחוברים (דמות).
 *
 * לכל חלק שתי תצוגות שנבנות יחד ועוברים ביניהן במתג:
 *  1. "מראה סופי" (real)   — טבעות חוט + בליטות תפרים, כמו חלק אמיתי.
 *  2. "תצוגת סריגה" (stitch) — כל עין כתפר X בולט (כמו סימון sc).
 *
 * API מרכזי:
 *   showScene(items)  — items: [{ model, matrices, color, active, partId }]
 *   setViewMode('real'|'stitch')
 *   setShowChangeColors(flag)
 *   highlightRow(rowNumber) — פועל על החלקים הפעילים (active)
 *
 * טכניקה: InstancedMesh לתפרים ולבליטות — אלפי אלמנטים בקריאת ציור אחת.
 */

(function (global) {
  'use strict';

  var CHANGE_COLORS = {
    start:    0xe91e63,
    increase: 0x4caf50,
    constant: 0x2196f3,
    decrease: 0xff9800,
    unknown:  0x9e9e9e
  };

  var HIGHLIGHT_COLOR = 0xffeb3b;
  var DEFAULT_YARN = 0xe0883e;

  var TILT = 0.5; // הטיית רגלי ה-X ברדיאנים (~29 מעלות)

  // ---- מפת באמפ של סיב חוט (נוצרת פעם אחת, משותפת לכל החלקים) ----
  var _fiberBump = null;
  function getFiberBump() {
    if (_fiberBump) return _fiberBump;
    var c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    // משיכות אלכסוניות קצרות — מדמות פיתול סיבים, שובר את החלקות ה"פלסטית"
    for (var i = 0; i < 1400; i++) {
      var x = Math.random() * 256, y = Math.random() * 256;
      var a = (Math.random() * 0.6 - 0.3) + Math.PI / 4;
      var len = 3 + Math.random() * 5;
      var sh = Math.random() < 0.5;
      ctx.strokeStyle = sh ? 'rgba(40,40,40,0.5)' : 'rgba(230,230,230,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    _fiberBump = tex;
    return tex;
  }

  /** חומר חוט פיזיקלי: מט מאוד, עם sheen קטיפתי ובאמפ סיב עדין */
  function makeYarnMaterial(color, repeatU, repeatV) {
    var bump = getFiberBump().clone();
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    bump.repeat.set(repeatU || 28, repeatV || 28);
    bump.needsUpdate = true;
    var sheenTint = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.3);
    var mat = new THREE.MeshPhysicalMaterial({
      color: color,
      roughness: 0.96,
      metalness: 0.0,
      bumpMap: bump,
      bumpScale: 0.025,
      envMapIntensity: 0.5
    });
    // sheen קטיפתי — ב-Three.js r128 הוא Color (לא float). מטופל בזהירות לפי הגרסה.
    try {
      if (mat.sheen instanceof THREE.Color || mat.sheen === null) {
        mat.sheen = sheenTint;            // r128: sheen הוא צבע
      } else if (typeof mat.sheen === 'number') {
        mat.sheen = 1.0;                  // r132+: sheen הוא עוצמה
        if ('sheenRoughness' in mat) mat.sheenRoughness = 0.85;
        if (mat.sheenColor) mat.sheenColor.copy(sheenTint);
      }
    } catch (e) { /* בלי sheen — עדיין נראה טוב מ-IBL+roughness */ }
    return mat;
  }

  function Viewer3D(containerEl) {
    this.container = containerEl;
    this.sceneRoot = null;
    this.builds = [];            // אובייקט בנייה לכל מופע של חלק
    this.highlightedRow = null;
    this.showChangeColors = false;
    this.viewMode = 'real';

    this._initScene();
    this._animate();
  }

  Viewer3D.prototype._initScene = function () {
    var w = this.container.clientWidth;
    var h = this.container.clientHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf6f3ee);

    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 5000);
    this.camera.position.set(0, 30, 90);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(window.devicePixelRatio || 1);
    this.renderer.setSize(w, h);
    // ניהול צבע: עבודה ב-sRGB פלט + tone mapping קולנועי (ACES) — מסיר את המראה ה"שטוח"
    if (THREE.sRGBEncoding !== undefined) this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    this.container.appendChild(this.renderer.domElement);

    // ---- תאורת סביבה (IBL) — אור רך ועקיף מכל הכיוונים, הבסיס למראה לא־פלסטי ----
    this._setupEnvironment();

    // אורות ישירים עדינים מעל ה-IBL: key חמים + fill קריר חלש
    var hemi = new THREE.HemisphereLight(0xfff6ec, 0xb9a98f, 0.18);
    this.scene.add(hemi);
    var dir = new THREE.DirectionalLight(0xfff2e0, 0.42);
    dir.position.set(60, 100, 70);
    this.scene.add(dir);
    var dir2 = new THREE.DirectionalLight(0xdce8ff, 0.12);
    dir2.position.set(-70, 30, -50);
    this.scene.add(dir2);

    this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;

    var grid = new THREE.GridHelper(300, 30, 0xd8cfc2, 0xe8e1d6);
    grid.position.y = -0.5;
    this.scene.add(grid);

    var self = this;
    window.addEventListener('resize', function () { self.resize(); });
  };

  /**
   * בונה סביבת IBL רכה (studio) באמצעות PMREMGenerator על גרדיאנט פרוצדורלי.
   * התוצאה מוזרקת ל-scene.environment וכל החומרים הפיזיקליים מקבלים אור עקיף.
   */
  Viewer3D.prototype._setupEnvironment = function () {
    try {
      var c = document.createElement('canvas');
      c.width = 64; c.height = 256;
      var ctx = c.getContext('2d');
      // גרדיאנט אנכי: "תקרה" בהירה וחמה ← "רצפה" קרמית כהה יותר
      var g = ctx.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0.00, '#efe7d8');
      g.addColorStop(0.45, '#d8ccb6');
      g.addColorStop(0.75, '#b6a98f');
      g.addColorStop(1.00, '#8c8270');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 256);
      // "אשנב אור" רך בחלק העליון — נותן היילייט עדין על החוט
      var soft = ctx.createRadialGradient(32, 40, 2, 32, 40, 60);
      soft.addColorStop(0, 'rgba(255,252,245,0.6)');
      soft.addColorStop(1, 'rgba(255,252,245,0)');
      ctx.fillStyle = soft;
      ctx.fillRect(0, 0, 64, 120);

      var tex = new THREE.CanvasTexture(c);
      tex.mapping = THREE.EquirectangularReflectionMapping;

      var pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      var envRT = pmrem.fromEquirectangular(tex);
      this.scene.environment = envRT.texture;
      tex.dispose();
      pmrem.dispose();
    } catch (e) {
      // אם משהו נכשל — נמשיך עם אורות ישירים בלבד, בלי להפיל את התצוגה
      if (window.console) console.warn('IBL setup skipped:', e);
    }
  };

  Viewer3D.prototype.resize = function () {
    var w = this.container.clientWidth;
    var h = this.container.clientHeight;
    if (w === 0 || h === 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  Viewer3D.prototype._animate = function () {
    var self = this;
    function loop() {
      requestAnimationFrame(loop);
      self.controls.update();
      self.renderer.render(self.scene, self.camera);
    }
    loop();
  };

  Viewer3D.prototype._clearScene = function () {
    if (!this.sceneRoot) return;
    var root = this.sceneRoot;
    this.scene.remove(root);
    root.traverse(function (obj) {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          obj.material.forEach(function (m) { m.dispose(); });
        } else {
          obj.material.dispose();
        }
      }
    });
    this.sceneRoot = null;
    this.builds = [];
    this.highlightedRow = null;
  };

  /** כיווני המשטח לכל שורה (u — לאורך הפרופיל, n — נורמל החוצה) */
  function computeFrames(model) {
    var rings = model.rings;
    var frames = [];
    var last = rings[rings.length - 1];
    var closedTop = last.radius <= model.maxRadius * 0.45;

    for (var i = 0; i < rings.length; i++) {
      var pR, pY, nR, nY;
      if (i === 0) { pR = 0; pY = 0; }
      else { pR = rings[i - 1].radius; pY = rings[i - 1].y; }

      if (i === rings.length - 1) {
        if (closedTop) { nR = 0; nY = model.totalHeight; }
        else { nR = rings[i].radius; nY = rings[i].y + rings[i].deltaY; }
      } else {
        nR = rings[i + 1].radius; nY = rings[i + 1].y;
      }

      var dR = nR - pR, dY = nY - pY;
      var len = Math.sqrt(dR * dR + dY * dY) || 1;
      frames.push({
        uR: dR / len, uY: dY / len,
        nR: dY / len, nY: -dR / len
      });
    }
    return frames;
  }

  /**
   * בונה את כל הרכיבים של מופע חלק אחד (גוף + שתי תצוגות).
   * מחזיר אובייקט build עם המידע שצריך לצביעה והדגשה.
   */
  function buildPart(model, yarnColor) {
    var group = new THREE.Group();
    var rings = model.rings;
    var yarn = model.yarnThickness;
    var frames = computeFrames(model);
    var baseColor = new THREE.Color(yarnColor);
    // הגוף כהה מעט מהתפרים — כך המרווחים בין התפרים נקראים כצללים
    var bodyColor = baseColor.clone().multiplyScalar(0.78);

    // ---- גוף חלק: פרופיל עקומה רציפה, ללא חריצים ----
    var profile = CrochetModelBuilder.buildLatheProfile(model);
    if (profile.length >= 2) {
      var lathePoints = profile.map(function (p) {
        return new THREE.Vector2(Math.max(p.x, 0.001), p.y);
      });
      var curve = new THREE.SplineCurve(lathePoints);
      var smooth = curve.getPoints(Math.max(lathePoints.length * 5, 80))
        .map(function (v) { return new THREE.Vector2(Math.max(v.x, 0.001), v.y); });
      // מספר חזרות הבאמפ נגזר מהיקף/גובה כדי ששורות הסיב יישארו בקנה מידה אחיד
      var repV = Math.max(8, Math.round(rings.length * 2.2));
      var repU = Math.max(16, Math.round((2 * Math.PI * model.maxRadius) / Math.max(yarn, 0.5)));
      var body = new THREE.Mesh(
        new THREE.LatheGeometry(smooth, 96),
        makeYarnMaterial(bodyColor, repU, repV)
      );
      group.add(body);
    }

    // ---- שתי התצוגות ----
    var totalStitches = 0;
    for (var r = 0; r < rings.length; r++) totalStitches += rings[r].stitchCount;

    var stitchGroup = new THREE.Group();
    var realGroup = new THREE.Group();
    var rowStrands = new THREE.Group();
    var rowValleys = new THREE.Group();

    var legGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1);
    var legMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 });
    var legA = new THREE.InstancedMesh(legGeo, legMat, totalStitches);
    var legB = new THREE.InstancedMesh(legGeo, legMat.clone(), totalStitches);

    var bumpGeo = new THREE.SphereGeometry(1, 12, 8);
    var bumpMat = makeYarnMaterial(0xffffff, 1, 1); // צבע נקבע per-instance; חומר חוט מט עם sheen
    var bumps = new THREE.InstancedMesh(bumpGeo, bumpMat, totalStitches);

    var dummy = new THREE.Object3D();
    var basis = new THREE.Matrix4();
    var T = new THREE.Vector3(), U = new THREE.Vector3(), N = new THREE.Vector3();
    var zAxis = new THREE.Vector3(0, 0, 1);
    var qTiltA = new THREE.Quaternion().setFromAxisAngle(zAxis, TILT);
    var qTiltB = new THREE.Quaternion().setFromAxisAngle(zAxis, -TILT);
    var qStitch = new THREE.Quaternion().setFromAxisAngle(zAxis, 0.22); // נטיית התפר במישור הבד

    var idx = 0;
    var rowRanges = {};
    var rowTypes = {};
    var rowOrder = [];
    var toriByRow = {};

    for (var i = 0; i < rings.length; i++) {
      var ring = rings[i];
      var f = frames[i];
      var count = Math.max(ring.stitchCount, 1);
      var start = idx;

      var stitchW = (2 * Math.PI * Math.max(ring.radius, 0.01)) / count;
      var legR = Math.min(yarn * 0.28, Math.max(stitchW * 0.28, yarn * 0.10));
      var legLen = (ring.deltaS || ring.deltaY) * 1.2;

      // מראה סופי: טבעת חוט לשורה
      var tube = Math.min(ring.deltaY * 0.30, yarn * 0.30);
      var strandTube = Math.max(Math.min(ring.deltaY * 0.24, yarn * 0.24), yarn * 0.08);
      var strand = new THREE.Mesh(
        new THREE.TorusGeometry(Math.max(ring.radius, strandTube * 0.5), strandTube, 10, Math.max(64, count * 3)),
        makeYarnMaterial(baseColor, Math.max(12, count), 2)
      );
      strand.rotation.x = Math.PI / 2;
      strand.position.y = ring.y;
      strand.scale.set(1.006, 1.006, 1.006);
      rowStrands.add(strand);

      if (i > 0) {
        var prevRing = rings[i - 1];
        var valleyRadius = Math.max((prevRing.radius + ring.radius) * 0.5, strandTube);
        var valley = new THREE.Mesh(
          new THREE.TorusGeometry(valleyRadius, Math.max(strandTube * 0.23, yarn * 0.035), 6, 72),
          new THREE.MeshBasicMaterial({ color: bodyColor.clone().multiplyScalar(0.55), transparent: true, opacity: 0.32 })
        );
        valley.rotation.x = Math.PI / 2;
        valley.position.y = (prevRing.y + ring.y) * 0.5;
        rowValleys.add(valley);
      }

      var torus = new THREE.Mesh(
        new THREE.TorusGeometry(Math.max(ring.radius, tube * 0.5), tube, 8, 64),
        new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.9 })
      );
      torus.rotation.x = Math.PI / 2;
      torus.position.y = ring.y;
      torus.visible = false; // גלוי רק בהדגשת שורה או תצוגת צבעי שינוי
      realGroup.add(torus);
      toriByRow[ring.rowNumber] = torus;

      for (var s = 0; s < count; s++) {
        var th = ((s + (i % 2) * 0.5) / count) * Math.PI * 2;
        var cos = Math.cos(th), sin = Math.sin(th);

        T.set(-sin, 0, cos);
        U.set(cos * f.uR, f.uY, sin * f.uR);
        N.set(cos * f.nR, f.nY, sin * f.nR);
        basis.makeBasis(T, U, N);

        var px = cos * ring.radius + N.x * yarn * 0.05;
        var py = ring.y + N.y * yarn * 0.05;
        var pz = sin * ring.radius + N.z * yarn * 0.05;

        // תצוגת סריגה: X
        dummy.position.set(px, py, pz);
        dummy.quaternion.setFromRotationMatrix(basis).multiply(qTiltA);
        dummy.scale.set(legR, legLen, legR);
        dummy.updateMatrix();
        legA.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(px + N.x * legR * 0.6, py + N.y * legR * 0.6, pz + N.z * legR * 0.6);
        dummy.quaternion.setFromRotationMatrix(basis).multiply(qTiltB);
        dummy.scale.set(legR, legLen, legR);
        dummy.updateMatrix();
        legB.setMatrixAt(idx, dummy.matrix);

        // מראה סופי: תפר סגלגל — גבוה מרוחב (כמו עמודי ה-V), נטוי, צמוד לשכנים
        var rowH = ring.deltaY;
        var stW  = stitchW * 0.52;                       // רוחב (סביב) — קצת פחות מרוחב עין שלם ⇐ מרווח דק
        var stH  = Math.min(rowH * 0.80, stitchW * 1.25); // גובה (לאורך הטור)
        var stD  = Math.max(tube, yarn * 0.55);          // עומק החוצה — בליטה רכה
        dummy.position.set(
          px + N.x * stD * 0.25,
          py + N.y * stD * 0.25,
          pz + N.z * stD * 0.25
        );
        dummy.quaternion.setFromRotationMatrix(basis).multiply(qStitch);
        dummy.scale.set(stW, stH, stD);
        dummy.updateMatrix();
        bumps.setMatrixAt(idx, dummy.matrix);

        idx++;
      }

      rowRanges[ring.rowNumber] = [start, idx];
      rowTypes[ring.rowNumber] = ring.changeType;
      rowOrder.push(ring.rowNumber);
    }

    legA.instanceMatrix.needsUpdate = true;
    legB.instanceMatrix.needsUpdate = true;
    bumps.instanceMatrix.needsUpdate = true;

    stitchGroup.add(legA);
    stitchGroup.add(legB);
    realGroup.add(rowValleys);
    realGroup.add(rowStrands);
    // מראה סופי: שכבת התפרים הסגלגלים על הגוף — זה מה שגורם לו להיקרא כקרושה
    realGroup.add(bumps);
    group.add(stitchGroup);
    group.add(realGroup);

    return {
      group: group,
      stitchGroup: stitchGroup,
      realGroup: realGroup,
      instancedMeshes: [legA, legB, bumps],
      toriByRow: toriByRow,
      rowRanges: rowRanges,
      rowTypes: rowTypes,
      rowOrder: rowOrder,
      baseColor: baseColor,
      model: model,
      active: false
    };
  }

  /**
   * מציג סצנה — חלק בודד או דמות שלמה.
   * @param items - [{ model, matrices: [Matrix4], color, active, partId }]
   */
  Viewer3D.prototype.showScene = function (items) {
    this._clearScene();
    if (!items || items.length === 0) return;

    var root = new THREE.Group();
    var bbox = new THREE.Box3();
    var self = this;

    items.forEach(function (item) {
      if (!item.model || item.model.rings.length === 0) return;
      var matrices = item.matrices && item.matrices.length > 0
        ? item.matrices
        : [new THREE.Matrix4()];

      matrices.forEach(function (m) {
        var build = buildPart(item.model, item.color || DEFAULT_YARN);
        build.active = !!item.active;
        build.partId = item.partId;
        build.group.applyMatrix4(m);
        root.add(build.group);
        self.builds.push(build);

        // עדכון תיבה תוחמת לפי קצוות החלק
        var R = item.model.maxRadius;
        var H = item.model.totalHeight;
        [[-R, 0, -R], [R, 0, R], [-R, H, -R], [R, H, R]].forEach(function (c) {
          bbox.expandByPoint(new THREE.Vector3(c[0], c[1], c[2]).applyMatrix4(m));
        });
      });
    });

    if (this.builds.length === 0) return;

    // צל רך מתחת לדמות
    var center = bbox.getCenter(new THREE.Vector3());
    var size = bbox.getSize(new THREE.Vector3());
    var shadowR = Math.max(size.x, size.z) * 0.65 + 1;
    var shadow = new THREE.Mesh(
      new THREE.CircleGeometry(shadowR, 48),
      new THREE.MeshBasicMaterial({ color: 0x4a4036, transparent: true, opacity: 0.13 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(center.x, -0.4, center.z);
    root.add(shadow);

    this.scene.add(root);
    this.sceneRoot = root;

    this._applyViewMode();
    this._applyColors();

    // התאמת מצלמה לגודל הסצנה
    var span = Math.max(size.x, size.y, size.z, 1);
    this.controls.target.copy(center);
    this.camera.position.set(
      center.x + span * 0.9,
      center.y + span * 0.7,
      center.z + span * 1.5
    );
    this.camera.near = span / 100;
    this.camera.far = span * 50;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  };

  Viewer3D.prototype._applyViewMode = function () {
    var mode = this.viewMode;
    this.builds.forEach(function (b) {
      b.stitchGroup.visible = mode === 'stitch';
      b.realGroup.visible = mode === 'real';
    });
  };

  Viewer3D.prototype.setViewMode = function (mode) {
    this.viewMode = mode === 'stitch' ? 'stitch' : 'real';
    this._applyViewMode();
  };

  /** צביעה: חלקים פעילים מקבלים הדגשה/צבעי שינוי, השאר בצבע החוט שלהם */
  Viewer3D.prototype._applyColors = function () {
    var color = new THREE.Color();
    var self = this;

    this.builds.forEach(function (b) {
      for (var r = 0; r < b.rowOrder.length; r++) {
        var rowNumber = b.rowOrder[r];
        var range = b.rowRanges[rowNumber];

        if (b.active && rowNumber === self.highlightedRow) {
          color.setHex(HIGHLIGHT_COLOR);
        } else if (b.active && self.showChangeColors) {
          color.setHex(CHANGE_COLORS[b.rowTypes[rowNumber]] || CHANGE_COLORS.unknown);
        } else {
          color.copy(b.baseColor);
        }

        var torus = b.toriByRow[rowNumber];
        if (torus) {
          var showRing = b.active && (rowNumber === self.highlightedRow || self.showChangeColors);
          torus.visible = !!showRing;
          if (showRing) torus.material.color.copy(color);
        }

        for (var i = range[0]; i < range[1]; i++) {
          for (var m = 0; m < b.instancedMeshes.length; m++) {
            b.instancedMeshes[m].setColorAt(i, color);
          }
        }
      }
      b.instancedMeshes.forEach(function (im) {
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      });
    });
  };

  Viewer3D.prototype.setShowChangeColors = function (flag) {
    this.showChangeColors = !!flag;
    this._applyColors();
  };

  /** הדגשת שורה — פועלת על כל המופעים של החלק הפעיל */
  Viewer3D.prototype.highlightRow = function (rowNumber) {
    var exists = this.builds.some(function (b) {
      return b.active && b.rowRanges[rowNumber];
    });
    if (this.highlightedRow === rowNumber) {
      this.highlightedRow = null;
    } else if (exists) {
      this.highlightedRow = rowNumber;
    } else {
      return null;
    }
    this._applyColors();
    return this.highlightedRow;
  };

  global.Viewer3D = Viewer3D;

})(typeof window !== 'undefined' ? window : globalThis);
