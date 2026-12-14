// The interactive 3D viewer for the mobile app, loaded in a WebView from liftcamp.app/3d/viewer.html.
// Built by build_app_viewer.sh into one self-contained page (three, engine and body solver inline).
// Bodies come one per file (body-male.json, body-female.json, made by split_body.py), so the app only
// downloads the body it shows.
//   window.__lcPreload({ build, base })   fetch the body now, draw nothing (the app calls this in the background)
//   window.__lcShow({ motion, muscles, build, base, floor })   build the scene and draw the exercise
//   window.__lcBuild(build, muscles)   switch body (fetches the other file the first time)
// The page answers through ReactNativeWebView.postMessage: {type:'loaded'} when it can take calls,
// {type:'preloaded'} once a body is in, {type:'ready'} once drawn, {type:'error', message} on failure.
import { createStage } from './engine.js';

const post = (m) => { try { window.ReactNativeWebView?.postMessage(JSON.stringify(m)); } catch {} };
let stage = null, mesh = null;
const pending = {};

// Fetch one body and merge it into the shared mesh data (the engine reads mesh.builds[name] when it builds).
function loadBody(build, base = '/3d/') {
  if (mesh?.builds?.[build]?.pos) return Promise.resolve(mesh);
  return (pending[build] ??= fetch(`${base}body-${build}.json`)
    .then((r) => { if (!r.ok) throw new Error(`body-${build}.json ${r.status}`); return r.json(); })
    .then((d) => { if (!mesh) mesh = d; else mesh.builds[build] = d.builds[build]; return mesh; })
    .finally(() => { delete pending[build]; }));
}

window.__lcPreload = ({ build = 'male', base } = {}) => {
  loadBody(build, base).then(() => post({ type: 'preloaded' }), (e) => post({ type: 'error', message: String(e && e.message || e) }));
};
window.__lcShow = async ({ motion, muscles, build = 'male', base, floor }) => {
  try {
    await loadBody(build, base);
    if (!stage) stage = createStage(document.getElementById('stage'), { mesh, autoRotate: false, floor });
    stage.setBuild(build, muscles);
    stage.show(motion, muscles);
    stage.setMuscles(true);
    post({ type: 'ready' });
  } catch (e) { post({ type: 'error', message: String(e && e.message || e) }); }
};
window.__lcBuild = async (build, muscles, base) => {
  try { await loadBody(build, base); stage?.setBuild(build, muscles); post({ type: 'ready' }); }
  catch (e) { post({ type: 'error', message: String(e && e.message || e) }); }
};
window.__lcPlaying = (on) => { try { stage?.setPlaying(on); } catch {} };
window.addEventListener('error', (e) => post({ type: 'error', message: String(e.message) }));
post({ type: 'loaded' });
