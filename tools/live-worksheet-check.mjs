// Offline WebRTC negotiation with a simulated data channel. A synthetic mic, fixture page and local peer replace
// user devices, Firebase, and paid services. Run with PW pointing at Playwright.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { chromium } = await import(process.env.PW || 'playwright');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function cut(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return html.slice(a, b);
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => console.error(e.message));
  page.on('console', m => console.log(m.text()));
  await page.route('**/*', route => route.request().url() === 'https://localhost/' ?
    route.fulfill({ contentType: 'text/html', body: '<button id="voiceAiBtn">Jev</button><input hidden type="file" id="fileInput">' +
      cut('<div class="lessonBar" id="voiceBar"', '<div class="lessonBar" id="lessonBar"') }) : route.abort());
  await page.goto('https://localhost/');
  await page.addScriptTag({ content: `
    var $ = id => document.getElementById(id), toast = console.log, lessonTeacher = () => true;
    var currentUser = { uid:'test', getIdToken:async ()=>'fixture' }, currentDocId='paper', wsEpoch=1;
    var liveAppCheckToken=async ()=>'fixture', lessonCapture=null, currentPageNum=()=>1;
    var drawing, erasing, draggingSel, resizingSel, lassoing, lassoMoving, lassoResizing, lassoRotating;
    var activePointerId=null, lessonPlayback, lessonOpening, reviseMode=false, dirty=false;
    var selectedId, editingId, editModeId, lassoSel, textFocusTimer, tool;
    var annotations=[], undoStack=[], redoStack=[], LESSON_TYPES=['pen','text'];
    var canvas=document.createElement('canvas'), pages=[{num:1,baseW:600,baseH:800,canvas}];
    canvas.width=600; canvas.height=800;
    canvas.getContext('2d').fillStyle='white'; canvas.getContext('2d').fillRect(0,0,600,800);
    var clearLassoSel=()=>{}, setTool=t=>tool=t, setDirty=v=>dirty=v, renderAllOverlays=()=>{};
    var pushUndo=s=>undoStack.push(s), newAnnId=()=>String(annotations.length+1), annLocked=()=>false;
    var annNoteMin=()=>false,rotPt=p=>p;
    var round2=n=>Math.round(n*100)/100, aiWithDeadline=(fn,ms,signal)=>fn(signal);
    var calls=[], replies=[], peer=new RTCPeerConnection(), events, mic, video;
    var remote=document.createElement('video'); remote.muted=true;
    // Negotiate against a local browser peer, but do not rely on UDP/ICE
    // connectivity in CI. Inspect the sender's actual canvas track.
    const NativePeer = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends NativePeer {
      createDataChannel(label) {
        super.createDataChannel(label);
        return events = {readyState:'open',send:m=>replies.push(JSON.parse(m)),close(){}};
      }
      async setRemoteDescription(answer) {
        await super.setRemoteDescription(answer);
        const tx = this.getTransceivers().find(t=>t.receiver.track.kind==='video');
        if(tx.direction!=='sendonly' || tx.sender.track) throw Error('Unexpected video offer');
        const replace = tx.sender.replaceTrack.bind(tx.sender);
        tx.sender.replaceTrack = async track=>{
          await replace(track);
          if(track) { remote.srcObject=new MediaStream([tx.sender.track]); await remote.play(); }
        };
        events.onmessage({data:JSON.stringify({type:'session.started'})});
      }
    };
    var fetch=async (url,opts)=>{
      const body=JSON.parse(opts.body);
      if(url.endsWith('ansKeyJevCommand')) return Response.json({intent:'add',confidence:1,needsClarification:false});
      if(!url.endsWith('ansKeyLive')) throw Error('Unexpected endpoint');
      calls.push(body.action);
      if(body.action==='stop') return Response.json({stopped:true});
      await peer.setRemoteDescription({type:'offer',sdp:body.sdp});
      await peer.setLocalDescription(await peer.createAnswer());
      return Response.json({sessionId:'mock',sdp:peer.localDescription.sdp});
    };
    var askGemini=async prompt=>JSON.stringify({objects:[prompt.includes('check mark') ?
      {type:'pen',points:[{x:50,y:50},{x:100,y:100},{x:200,y:15}],width:12} :
      {type:'text',x:30,y:150,w:200,h:60,text:'Hello'}]});
  ` + cut('function openFilePicker()', 'async function loadPdfFromFile') +
    cut('var AnsKeyLive = (function', 'return { connect: connect };') + 'return { connect: connect };})();' +
    cut('function lessonSnapshot()', 'function lessonCaptureTick()') +
    cut('function annFrame(a)', 'function normWord(') + cut('function annBounds(a)', '/* Draw annotations straight') +
    cut('var ANN_DASH_STYLES =', 'function annNode(') + cut('function drawAnnsOnCtx(', '/* Full page (downscaled)') +
    cut('var voiceLive = null;', '/* ================= End Chung GPT Voice AI') });
  page.on('dialog', d => d.accept());
  await page.click('#voiceAiBtn');
  await page.waitForFunction(() => voiceLive?.phase === 'live' && remote.videoWidth);
  await page.evaluate(() => { mic=voiceLive.stream.getAudioTracks()[0]; video=voiceLive.video; });
  async function speak(command, id) {
    await page.evaluate(([delta,id]) => {
      events.onmessage({data:JSON.stringify({type:'session.input_transcript.delta',delta})});
      events.onmessage({data:JSON.stringify({type:'session.delegation.created',delegation:{target:'client',id}})});
    }, [command,id]);
    await page.waitForFunction(id => replies.some(r => r.delegation_id===id), id);
    return page.evaluate(id => replies.find(r => r.delegation_id===id).content, id);
  }
  assert.match(await speak('Jev, select the pen.', 'a'), /Selected the pen/);
  assert.match(await speak('Draw a check mark.', 'b'), /Added/);
  await page.waitForFunction(() => {
    const c=document.createElement('canvas').getContext('2d');
    c.drawImage(remote,0,0,150,200);
    return c.getImageData(19,19,1,1).data[0]<140;
  });
  assert.match(await speak('Type Hello.', 'c'), /Added/);
  assert.deepEqual(await page.evaluate(() => [tool,annotations[0].type,annotations[1].text,undoStack.length]), ['pen','pen','Hello',2]);
  assert.match(await speak('Open a PDF.', 'd'), /save/);
  await page.evaluate(() => { dirty=false; });
  assert.match(await speak('Open a PDF.', 'e'), /Click/);
  const picker = page.waitForEvent('filechooser');
  await page.click('#voiceFileBtn');
  await picker;
  assert.deepEqual(await page.evaluate(() => [voiceLive,mic.readyState,video.readyState,calls]), [null,'ended','ended',['start','stop']]);
  console.log('Live worksheet loopback passed.');
} finally { await browser.close(); }
