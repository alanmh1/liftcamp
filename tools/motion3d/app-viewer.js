// The interactive 3D viewer for the mobile app, loaded in a WebView from liftcamp.app/3d/viewer.html.
// Built by build_app_viewer.sh into one self-contained page (three, engine and body solver inline).
// The app sends the exercise with window.__lcShow({ motion, muscles, build, meshUrl }); the page answers
// with ReactNativeWebView.postMessage: {type:'loaded'} when ready for it, {type:'ready'} once drawn,
// {type:'error', message} if anything fails (no WebGL, body.json not reachable).
import { createStage } from './engine.js';

const post = (m) => { try { window.ReactNativeWebView?.postMessage(JSON.stringify(m)); } catch {} };
let stage = null, mesh = null;

window.__lcShow = async ({ motion, muscles, build, meshUrl, floor }) => {
  try {
    if (!mesh) { const r = await fetch(meshUrl); if (!r.ok) throw new Error(`body.json ${r.status}`); mesh = await r.json(); }
    if (!stage) stage = createStage(document.getElementById('stage'), { mesh, autoRotate: false, floor });
    if (build === 'female') stage.setBuild('female', muscles);
    stage.show(motion, muscles);
    stage.setMuscles(true);
    post({ type: 'ready' });
  } catch (e) { post({ type: 'error', message: String(e && e.message || e) }); }
};
window.__lcBuild = (build, muscles) => { try { stage?.setBuild(build, muscles); } catch (e) { post({ type: 'error', message: String(e) }); } };
window.__lcPlaying = (on) => { try { stage?.setPlaying(on); } catch {} };
window.addEventListener('error', (e) => post({ type: 'error', message: String(e.message) }));
post({ type: 'loaded' });
