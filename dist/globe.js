import { landCoordinates } from './land.js';

const radians = Math.PI / 180;
const clampTilt = value => Math.max(-80, Math.min(80, value));
const startView = { lon: 22, lat: 25, zoom: 1 };

function vector(lon, lat) {
  const horizontal = Math.cos(lat * radians);
  return [horizontal * Math.sin(lon * radians), Math.sin(lat * radians), horizontal * Math.cos(lon * radians)];
}

const land = [];
for (let index = 0; index < landCoordinates.length; index += 2) {
  land.push(vector(landCoordinates[index], landCoordinates[index + 1]));
}
const graticule = [];
const meridian = lon => Array.from({ length: 91 }, (_, index) => vector(lon, index * 2 - 90));
for (let lat = -60; lat <= 60; lat += 30) {
  graticule.push(Array.from({ length: 181 }, (_, index) => vector(index * 2 - 180, lat)));
}
for (let lon = -180; lon < 180; lon += 30) graticule.push(meridian(lon));

export function makeGlobe(canvas, controls, onSelect) {
  const context = canvas.getContext('2d');
  if (!context) throw Error('Глобус недоступен');
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  let view = { ...startView };
  let target = null;
  let selected = null;
  let activeMeridian = [];
  let cities = [];
  let visibleMarkers = [];
  let rotating = !media.matches;
  let visible = false;
  let drag = null;
  let frame = 0;
  let last = 0;
  let width = 0;
  let height = 0;

  function paint(time) {
    if (!width || !height) return;
    const radius = Math.min(width * .36, height * .38) * view.zoom;
    const centerX = width * .49;
    const centerY = height * .46;
    const sin = Math.sin(view.lon * radians);
    const cos = Math.cos(view.lon * radians);
    const pitchSin = Math.sin(view.lat * radians);
    const pitchCos = Math.cos(view.lat * radians);
    function project([x, y, z]) {
      const depth = x * sin + z * cos;
      return [
        centerX + radius * (x * cos - z * sin),
        centerY - radius * (y * pitchCos - depth * pitchSin),
        y * pitchSin + depth * pitchCos,
      ];
    }
    function circle(x, y, r) {
      context.beginPath();
      context.arc(x, y, r, 0, Math.PI * 2);
    }
    function line(path) {
      context.beginPath();
      let previousVisible = false;
      for (const point of path) {
        const [x, y, depth] = project(point);
        if (depth < 0) {
          previousVisible = false;
          continue;
        }
        if (previousVisible) context.lineTo(x, y);
        else context.moveTo(x, y);
        previousVisible = true;
      }
      context.stroke();
    }

    context.clearRect(0, 0, width, height);
    const halo = context.createRadialGradient(centerX, centerY, radius * .85, centerX, centerY, radius * 1.35);
    halo.addColorStop(0, '#4df3db80');
    halo.addColorStop(.52, '#46bcd34d');
    halo.addColorStop(1, '#1b97bf00');
    context.fillStyle = halo;
    context.fillRect(0, 0, width, height);

    const water = context.createRadialGradient(centerX - radius * .4, centerY - radius * .57, 0, centerX, centerY, radius);
    water.addColorStop(0, '#224e59');
    water.addColorStop(.64, '#0f3342');
    water.addColorStop(.91, '#102c3c');
    water.addColorStop(1, '#35869b');
    circle(centerX, centerY, radius);
    context.fillStyle = water;
    context.fill();
    context.strokeStyle = '#7cebf0a0';
    context.lineWidth = 1.4;
    context.stroke();

    context.strokeStyle = '#c9faff26';
    context.lineWidth = .55;
    graticule.forEach(line);
    if (activeMeridian.length) {
      context.strokeStyle = '#d1ff80b0';
      context.lineWidth = 1.5;
      line(activeMeridian);
    }

    const bright = [];
    context.fillStyle = '#5ac3c2a0';
    context.beginPath();
    for (const point of land) {
      const [x, y, depth] = project(point);
      if (depth <= .037) continue;
      const dot = Math.max(.58, radius * .0093) * (.44 + .56 * depth);
      if (depth > .65) bright.push([x, y, dot]);
      else {
        context.moveTo(x + dot, y);
        context.arc(x, y, dot, 0, Math.PI * 2);
      }
    }
    context.fill();
    context.beginPath();
    for (const [x, y, dot] of bright) {
      context.moveTo(x + dot, y);
      context.arc(x, y, dot, 0, Math.PI * 2);
    }
    context.fillStyle = '#9cf5d2';
    context.fill();

    visibleMarkers = [];
    for (const city of cities) {
      const [x, y, depth] = project(city.vector);
      if (depth < .07) continue;
      visibleMarkers.push({ x, y, city: city.city });
      const focused = city.city === selected;
      const ring = focused && !media.matches && (rotating || target)
        ? 12 + 3 * Math.sin(time / 160) : 11;
      circle(x, y, focused ? ring : 8);
      context.fillStyle = focused ? '#d5ff8270' : '#c6fa7855';
      context.fill();
      circle(x, y, focused ? 4.5 : 3.2);
      context.fillStyle = '#e6ff99';
      context.fill();

      if (focused && width > 295) {
        context.font = '700 13px Arial, sans-serif';
        const label = city.city;
        const labelWidth = context.measureText(label).width;
        const textX = x + labelWidth + 18 > width ? x - labelWidth - 12 : x + 12;
        context.lineJoin = 'round';
        context.lineWidth = 4;
        context.strokeStyle = '#0a2533';
        context.strokeText(label, textX, y - 10);
        context.fillStyle = '#f6ffdf';
        context.fillText(label, textX, y - 10);
      }
    }
  }

  function tick(time) {
    frame = 0;
    if (!visible || document.hidden) { last = 0; return; }
    if (target && !drag) {
      const delta = ((target.lon - view.lon) % 360 + 540) % 360 - 180;
      view.lon += delta * .17;
      view.lat += (target.lat - view.lat) * .17;
      view.zoom += (target.zoom - view.zoom) * .17;
      if (Math.abs(delta) + Math.abs(target.lat - view.lat) < .22 && Math.abs(target.zoom - view.zoom) < .005) {
        view = { ...target };
        target = null;
      }
    } else if (rotating && !drag && last) {
      view.lon += Math.min(time - last, 65) * .006;
    }
    last = time;
    paint(time);
    if ((target || rotating) && !drag) schedule();
  }

  function schedule() {
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(tick);
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    if (width && height) context.setTransform(ratio, 0, 0, ratio, 0, 0);
    schedule();
  }

  function setRotation(state) {
    rotating = state;
    controls.motion.textContent = rotating ? 'Пауза' : 'Вращать';
    controls.motion.setAttribute('aria-pressed', String(rotating));
    last = 0;
    schedule();
  }

  function pan(destination) {
    if (media.matches) {
      view = { ...destination };
      target = null;
    } else target = destination;
    schedule();
  }

  function zoom(delta) {
    const next = target || view;
    pan({ ...next, zoom: Math.min(1.24, Math.max(.72, next.zoom + delta)) });
  }

  controls.motion.onclick = () => setRotation(!rotating);
  controls.zoomIn.onclick = () => zoom(.12);
  controls.zoomOut.onclick = () => zoom(-.12);
  controls.reset.onclick = () => {
    pan({ ...startView });
    setRotation(!media.matches);
  };
  canvas.addEventListener('keydown', event => {
    const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[event.key];
    if (!step) return;
    event.preventDefault();
    target = null;
    setRotation(false);
    view.lon += step[0];
    view.lat = clampTilt(view.lat + step[1]);
    schedule();
  });
  canvas.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0) return;
    target = null;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, lon: view.lon, lat: view.lat, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.hypot(dx, dy) > 5) drag.moved = true;
    if (!drag.moved) return;
    view.lon = drag.lon - dx * .43;
    view.lat = clampTilt(drag.lat + dy * .36);
    schedule();
  });
  canvas.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    if (!drag.moved) {
      const rect = canvas.getBoundingClientRect();
      let closest = 21;
      let city;
      for (const marker of visibleMarkers) {
        const distance = Math.hypot(marker.x - (event.clientX - rect.left), marker.y - (event.clientY - rect.top));
        if (distance < closest) {
          closest = distance;
          city = marker.city;
        }
      }
      if (city) onSelect(city);
    }
    drag = null;
    last = 0;
    schedule();
  });
  canvas.addEventListener('lostpointercapture', () => {
    drag = null;
    last = 0;
    schedule();
  });
  document.addEventListener('visibilitychange', () => { last = 0; schedule(); });
  media.addEventListener('change', () => {
    if (media.matches && target) { view = target; target = null; }
    setRotation(!media.matches);
  });
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    last = 0;
    if (visible) schedule();
  }).observe(canvas);

  setRotation(rotating);
  resize();

  return {
    setCities(locations) {
      cities = locations.filter(item => item.active && Number.isFinite(item.lon) && Number.isFinite(item.lat))
        .map(item => ({ ...item, vector: vector(item.lon, item.lat) }));
      schedule();
    },
    select(name) {
      const item = cities.find(city => city.city === name);
      selected = item?.city || null;
      activeMeridian = item ? meridian(item.lon) : [];
      if (item) {
        setRotation(false);
        pan({ lon: item.lon, lat: clampTilt(item.lat), zoom: 1.13 });
      }
      schedule();
    },
  };
}
