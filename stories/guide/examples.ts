import { journeyExamples } from './journey-examples';
import { fujiPoints, fujiRegion, shapes } from './fuji';
import { waveTour } from './wave-tour';
import { mapExamples } from './map-examples';
import { works, service, landmarks } from './collection';
import { fujiAtSea, details, service as fujiService } from './fuji-at-sea';

// Use public URLs in copied examples so they work outside the Vite build.
const met = 'https://images.metmuseum.org/CRDImages/';
const wave = met + 'as/original/DP130155.jpg';
const print = met + 'as/original/DP141042.jpg';
const park = met + 'ep/original/DP259921.jpg';
const venice = met + 'ep/original/DP169568.jpg';
const socrates = met + 'ep/original/DP-13139-001.jpg';
const openImage = (url: string) => `const viewer = await atlas.image(element,
  '${url}',
  { maxOverZoom: 5 }
)`;
const registration = `// #region Print landmarks
// Matching points in JP2569 and JP1847, measured in source pixels.
const registration = [
${landmarks
  .map(({ source, target }) => '  { source: [' + source.join(', ') + '], target: [' + target.join(', ') + '] },')
  .join('\n')}
]
// #endregion`;
const stops = `[
${waveTour.map((stop) => '  ' + JSON.stringify(stop) + ',').join('\n')}
]`;
const shapeData = `// #region Drawing tools
const tools = ${JSON.stringify(Object.fromEntries(shapes.map(([id, , label]) => [id, label])))}
// #endregion`;
const polygonImports = `import { atlas } from '@atlas-viewer/atlas/standalone'
import { createPolygonEditor } from '@atlas-viewer/atlas/polygon-editor'`;
const polygonScene = `const viewer = atlas(element, {
  initialView: { region: ${JSON.stringify(fujiRegion)} },
  maxOverZoom: 5
})
viewer.addImage({src: '${wave}', width: 3859, height: 2594})
const editor = createPolygonEditor(viewer, {
  shape: {
    id: 'fuji',
    // #region Mount Fuji in image pixels
    points: ${JSON.stringify(fujiPoints)},
    // #endregion
    open: false,
  },
  onChange: shape => console.log(shape.points)
})

${shapeData}

const start = document.createElement('select')
start.setAttribute('aria-label','New shape')
start.add(new Option('New shape',''))
for (const [id, label] of Object.entries(tools)) start.add(new Option(label,id))
start.onchange = () => {
  if (start.value) editor.startShape(/** @type {keyof typeof tools} */ (start.value))
  start.value = ''
}
const finish = document.createElement('button')
finish.textContent = 'Finish'
finish.onclick = () => editor.finishShape()
const restore = document.createElement('button')
restore.textContent = 'Restore Fuji'
restore.onclick = () => editor.resetShape()
element.after(start, finish, restore)`;
const cup = '{ x: 1870, y: 1040, width: 355, height: 315 }';

function standalone(imports: string, body: string, entry = '/standalone') {
  return `import { ${imports} } from '@atlas-viewer/atlas${entry}'

// Give the viewer a height in CSS.
const element = document.getElementById('viewer')
if (!element) throw new Error('Missing viewer element')

${body}`;
}

function region({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
  return `{ x: ${x}, y: ${y}, width: ${width}, height: ${height} }`;
}

function angleControl(label: string, initial: number, limit: number) {
  return `const angle = document.createElement('input')
angle.type = 'range'
angle.min = '${-limit}'
angle.max = '${limit}'
angle.value = '${initial}'
angle.setAttribute('aria-label','${label}')
element.before(angle)`;
}

export const examples = [
  {
    group: 'Essentials',
    id: 'image',
    title: 'Pan and zoom',
    art: works.wave,
    icon: 'image',
    hint: 'Drag to pan. Scroll or pinch to explore the fine lines of the print.',
    alternate: `import { AtlasAuto, AtlasImage } from '@atlas-viewer/atlas/canvas'

export function Wave() {
  return <AtlasAuto width="100%" height={500} maxOverZoom={5}>
    <AtlasImage src="${wave}" />
  </AtlasAuto>
}`,
    code: `${openImage(wave)}
// Call viewer.destroy() on unmount.`,
  },
  {
    group: 'Essentials',
    id: 'iiif',
    title: 'IIIF deep zoom',
    art: works.portrait,
    icon: 'tiles',
    hint: 'Zoom into the brushwork. Harvard serves finer tiles as you move closer.',
    alternate: `import { AtlasAuto, ImageService } from '@atlas-viewer/atlas'

export function Portrait() {
  return <AtlasAuto width="100%" height={500} maxOverZoom={5}>
    <ImageService id="${service}" timeout={7000} />
  </AtlasAuto>
}`,
    code: `const service = '${service}'
const viewer = await atlas.iiif(element, service, {
  maxOverZoom: 5
})`,
  },
  {
    group: 'Essentials',
    id: 'hokusai',
    title: 'IIIF with a preview',
    art: fujiAtSea,
    icon: 'layers',
    hint: 'A small preview fills the frame while tiles arrive. Choose a detail to bring in the finer ones.',
    alternate: `import { AtlasAuto, AtlasImage, ImageService, useCamera } from '@atlas-viewer/atlas'

const service = '${fujiService}'
const birds = ${region(details[0])}

export function FujiAtSea() {
  const camera = useCamera()
  return <>
    <button onClick={() => camera.fit(birds, { padding: 24, duration: 1200 })}>Spray and birds</button>
    <button onClick={() => camera.home()}>Whole page</button>
    <AtlasAuto width="100%" height={500} camera={camera} maxOverZoom={3}>
      <AtlasImage src={service + '/full/1487,/0/default.jpg'} width={5946} height={4824} />
      <ImageService id={service} />
    </AtlasAuto>
  </>
}`,
    code: `const service = '${fujiService}'

const viewer = atlas(element, { maxOverZoom: 3 })
viewer.addImage({ src: service + '/full/1487,/0/default.jpg', width: 5946, height: 4824 })
await viewer.addIIIF(service)

// Frame the birds, in image pixels.
await viewer.camera.fit(${region(details[0])}, { padding: 24, duration: 1200 })`,
  },
  {
    group: 'Essentials',
    id: 'rotate',
    title: 'Rotation',
    art: works.venice,
    icon: 'rotate',
    hint: 'Turn the horizon with the dial, then zoom into the waterfront.',
    alternate: `import { AtlasAuto, AtlasImage } from '@atlas-viewer/atlas/canvas'
import { useState } from 'react'

export function Venice() {
  const [angle, setAngle] = useState(15)
  return <>
    <input aria-label="Rotation" type="range" min={-180} max={180}
      value={angle} onChange={e => setAngle(e.currentTarget.valueAsNumber)} />
    <AtlasAuto width="100%" height={500} viewRotation={angle}>
      <AtlasImage src="${venice}" />
    </AtlasAuto>
  </>
}`,
    code: `${openImage(venice)}
viewer.camera.rotateBy(15)`,
  },
  {
    group: 'Essentials',
    id: 'padding',
    title: 'Home padding',
    icon: 'panels',
    art: works.venice,
    hint: 'Collapse the caption to refit the painting. Zoom in and pan the lower edge above the caption.',
    alternate: `import { AtlasAuto, AtlasImage, HomeInset } from '@atlas-viewer/atlas/canvas'

export function CaptionedView() {
  return <AtlasAuto width="100%" height={500} homePadding={18}>
    <AtlasImage src="${venice}" />
    <HomeInset side="bottom" style={{background:'white',padding:14}}>
      <details open>
        <summary>Turner’s Venice</summary>
        Follow the gondolas across the foreground.
      </details>
    </HomeInset>
  </AtlasAuto>
}`,
    code: `element.style.position='relative'
const viewer=await atlas.image(element,'${venice}',{homePadding:18})
const caption=document.createElement('details')
caption.style.cssText='position:absolute;bottom:0;left:0;right:0;background:white;padding:14px'
caption.innerHTML='<summary>Turner’s Venice</summary>Follow the gondolas across the foreground.'
caption.open=true
element.append(caption)
viewer.observeInset(caption,{side:'bottom'})

function dispose(){viewer.destroy();caption.remove()}`,
  },
  {
    group: 'Essentials',
    id: 'overview',
    title: 'Navigator',
    art: works.wave,
    icon: 'focus',
    hint: 'Drag the white frame to pan, or tap a point in the overview to move there.',
    alternate: `import { AtlasAuto, AtlasImage } from '@atlas-viewer/atlas/canvas'
export function Overview(){
  return <AtlasAuto width="100%" height={500} navigator={{position:'bottom-right',width:180}} initialView={{zoom:2.8}}>
    <AtlasImage src="${wave}" width={3859} height={2594}/>
  </AtlasAuto>
}`,
    code: `const viewer=await atlas.image(element,'${wave}',{
      navigator:{position:'bottom-right',width:180},
      initialView:{zoom:2.8}
    })`,
  },
  {
    group: 'Composition',
    id: 'regions',
    title: 'Guided regions',
    art: works.socrates,
    icon: 'focus',
    hint: 'Choose a detail to move the camera to its position in the painting.',
    alternate: `import { AtlasAuto, AtlasImage, useCamera } from '@atlas-viewer/atlas/canvas'
const detail={x:1640,y:935,width:790,height:526}
export function Regions(){
  const camera=useCamera()
  return <>
    <button onClick={()=>camera.fit(detail,{padding:32})}>The cup</button>
    <button onClick={()=>camera.home()}>Full painting</button>
    <AtlasAuto width="100%" height={500} camera={camera} motion={{fit:1100}}>
      <AtlasImage src="${socrates}"/>
    </AtlasAuto>
  </>
}`,
    code: `${openImage(socrates)}
await viewer.camera.fit({x:1640,y:935,width:790,height:526},{padding:32,duration:1100})`,
  },
  {
    group: 'Composition',
    id: 'scroll',
    title: 'Scroll through regions',
    art: works.wave,
    icon: 'layers',
    hint: 'Scroll over the print or drag the timeline. Reverse direction to retrace the same view.',
    alternate: `import { ScrollTour, AtlasImage } from '@atlas-viewer/atlas/canvas'
const stops=${stops} as const
export function WaveTour(){
  return <ScrollTour width="100%" height={500} stops={stops} smoothing={65}>
    <AtlasImage src="${wave}" width={3859} height={2594}/>
  </ScrollTour>
}`,
    code: `element.style.position='relative'
const viewer=await atlas.image(element,'${wave}',{interactive:false})
const tour=viewer.camera.tour(${stops})
const scroller=document.createElement('div')
scroller.style.cssText='position:absolute;inset:0;overflow-y:auto'
scroller.tabIndex=0
scroller.setAttribute('aria-label','Scroll through the print')
scroller.innerHTML='<div style="height:500%"></div>'
element.append(scroller)
tour.bindScroll(scroller,{smoothing:65})
function dispose(){viewer.destroy();scroller.remove()}`,
  },
  {
    group: 'Composition',
    id: 'compare',
    title: 'Image comparison',
    art: works.wave,
    icon: 'split',
    hint: 'Drag the divider across the wave. Switch off alignment to see how the scans differ in size and position.',
    alternate: `import { AtlasAuto, ImageComparison, type ImageRegistrationPoint } from '@atlas-viewer/atlas'
${registration.replace('const registration =', 'const registration: ImageRegistrationPoint[] =')}

export function Compare(){
  return <AtlasAuto width="100%" height={500}>
    <ImageComparison first="${wave}" second="${print}" registration={registration} divider />
  </AtlasAuto>
}`,
    code: standalone(
      'compareImages',
      `${registration.replace(
        'const registration =',
        '/** @type {import("@atlas-viewer/atlas/maps").ImageRegistrationPoint[]} */\nconst registration ='
      )}
const viewer = await compareImages(element, {
  first:'${wave}',second:'${print}',registration
})
// Switch to unregistered scans with viewer.comparison.setAlignment('stretch')`,
      '/comparison'
    ),
  },
  {
    group: 'Composition',
    id: 'collection',
    title: 'Multiple images',
    art: works.park,
    icon: 'layers',
    hint: 'Move between two landscapes in one continuous scene. Select an artist to frame their work.',
    alternate: `import { AtlasAuto, AtlasImage, ImageLayout } from '@atlas-viewer/atlas/canvas'
export function Landscapes(){
  return <AtlasAuto width="100%" height={500}>
    <ImageLayout gap={60} align="center">
      <AtlasImage src="${park}" />
      <AtlasImage src="${venice}" />
    </ImageLayout>
  </AtlasAuto>
}`,
    code: `const viewer=atlas(element)
const [park,venice]=await viewer.addImages(['${park}','${venice}'],{gap:60,align:'center'})
// Focus on the second image with viewer.camera.fit(venice)`,
  },
  {
    group: 'Composition',
    id: 'frames',
    title: 'Nested frames',
    art: works.venice,
    icon: 'tiles',
    hint: 'Tilt the outer frames, then focus on the right panel. The detail follows its rotation.',
    alternate: `import { AtlasAuto, useCamera } from '@atlas-viewer/atlas/canvas'
import { useState } from 'react'

export function Frames() {
  const camera = useCamera()
  const region = { x:42, y:400, width:529, height:380 }
  const [degrees, setDegrees] = useState(5)
  return <>
    <input type="range" aria-label="Panel tilt" min={-12} max={12} value={degrees}
      onChange={e=>setDegrees(e.currentTarget.valueAsNumber)}/>
    <button onClick={()=>camera.fit({node:"panel-2", region}, {padding:42})}>Right panel detail</button>
    <AtlasAuto camera={camera} width="100%" height={500}>
    <container width={2300} height={1500} clip>
      {[-1,0,1].map((direction,i) =>
        <container id={"panel-"+i} key={i} x={158 + 685*i} y={175} width={613} height={1150} clip
          rotation={direction * degrees} transformOrigin="center">
          <world-image uri="${venice}" display={{width:1959,height:1461}}
            target={{x:-653*i, y:-155, width:1959,height:1461}} />
        </container>
      )}
    </container>
  </AtlasAuto>
  </>
}`,
    code: `const viewer = atlas(element)
const group = new AtlasContainer({ width: 2300, height: 1500, clip: true })
const panels = [-1, 0, 1].map((direction, i) => {
  const panel = new AtlasContainer({
    id: "panel-"+i, x: 158 + 685 * i, y: 175, width: 613, height: 1150, clip: true,
    transformOrigin: 'center', rotation: direction * 5
  })
  panel.appendChild(new SingleImage({
    uri: '${venice}', width: 1959, height: 1461,
    x: -653 * i, y: -155
  }))
  group.appendChild(panel)
  return panel
})
viewer.world.appendChild(group)
const focusDetail = document.createElement('button')
focusDetail.textContent = 'Right panel detail'
focusDetail.onclick = () => viewer.camera.fit({
  node: panels[2], region: {x:42, y:400, width:529, height:380}
}, {padding:42})
element.after(focusDetail)

${angleControl('Panel tilt', 5, 12)}
angle.oninput = () => {
  const degrees = angle.valueAsNumber
  group.batch(() => {
    panels[0].update({ rotation: -degrees })
    panels[2].update({ rotation: degrees })
  })
}`,
    imports: 'atlas, AtlasContainer, SingleImage',
  },
  {
    group: 'Interaction',
    id: 'annotate',
    react: true,
    title: 'Draw and edit',
    icon: 'pen',
    art: works.socrates,
    hint: 'Select the cup to resize it. Click outside to finish, or draw a new region around another detail.',
    alternate: `import { atlas } from '@atlas-viewer/atlas/standalone'
import { createAnnotationEditor } from '@atlas-viewer/atlas/annotations'

const element = document.getElementById('viewer')
if (!element) throw new Error('Missing viewer element')
${openImage(socrates)}
const editor = createAnnotationEditor(viewer, {
  items: [{ id: 'cup', ...${cup} }],
  onChange: regions => console.log(regions)
})
const draw = document.createElement('button')
draw.textContent = 'Draw region'
draw.onclick = () => editor.draw()
element.before(draw)`,
    code: `import { AtlasAuto, AtlasImage, AnnotationEditor, useAnnotationEditor } from '@atlas-viewer/atlas/canvas'

export function Annotator() {
  const editor = useAnnotationEditor({items: [{id:'cup', ...${cup}}]})
  return <>
    <button onClick={editor.mode === 'idle' ? editor.draw : editor.cancel}>
      {editor.mode === 'idle' ? 'Draw region' : 'Done'}
    </button>
    <AtlasAuto height={500} width="100%">
      <AtlasImage src="${socrates}" />
      <AnnotationEditor editor={editor}/>
    </AtlasAuto>
  </>
}`,
  },
  {
    group: 'Interaction',
    id: 'polygon',
    title: 'Polygon editing',
    art: works.wave,
    icon: 'pen',
    hint: 'Click or drag an edge to add a point. Move a vertex, drag the filled shape, or start a new outline.',
    code: `${polygonImports}

const element = document.getElementById('viewer')
if (!element) throw new Error('Missing viewer element')
${polygonScene}
// Call viewer.destroy() to remove both the viewer and the editor.`,
    alternate: `import { useRef } from 'react'
import { AtlasAuto, AtlasImage } from '@atlas-viewer/atlas/canvas'
import { PolygonEditor, type InputShape, type PolygonEditorHandle, type PolygonDrawingTool } from '@atlas-viewer/atlas/polygon-editor/react'

// #region Mount Fuji in image pixels
const fuji: InputShape = {id:'fuji', open:false, points:${JSON.stringify(fujiPoints)}}
// #endregion

${shapeData}

export function MountFuji() {
  const editor = useRef<PolygonEditorHandle>(null)
  return <>
  <select aria-label="New shape" value="" onChange={e=>{
    if(e.target.value) editor.current?.startShape(e.target.value as PolygonDrawingTool)
  }}>
    <option value="">New shape</option>
    {Object.entries(tools).map(([id,label])=><option key={id} value={id}>{label}</option>)}
  </select>
  <button onClick={()=>editor.current?.finishShape()}>Finish</button>
  <button onClick={()=>editor.current?.resetShape()}>Restore Fuji</button>
  <AtlasAuto width="100%" height={500} initialView={{region: ${JSON.stringify(fujiRegion)}}}>
    <AtlasImage src="${wave}" width={3859} height={2594} />
    <PolygonEditor
      ref={editor}
      initialShape={fuji}
      onChange={shape => console.log(shape.points)}
    />
  </AtlasAuto>
  </>
}`,
  },
  {
    group: 'Interaction',
    id: 'popup',
    title: 'Annotation popup',
    art: works.socrates,
    icon: 'note',
    hint: 'Zoom or pan to move the cup. Its HTML note follows the frame and switches sides near an edge.',
    react: true,
    code: `import { AtlasAuto, AtlasImage, AnnotationPopup, useCamera } from '@atlas-viewer/atlas/canvas'

const region = ${cup}
export function Cup() {
  const camera = useCamera()
  return <AtlasAuto width="100%" height={500} camera={camera}>
    <AtlasImage src="${socrates}">
      <box target={region} relativeStyle style={{border:'2px solid white'}}/>
    </AtlasImage>
    <AnnotationPopup region={region} placement="right" offset={12}>
      <button onClick={() => camera.fit(region,{padding:90})}>The cup of hemlock</button>
    </AnnotationPopup>
  </AtlasAuto>
}`,
    alternate: standalone(
      'atlas',
      `const viewer = await atlas.image(element,'${socrates}')
const region = ${cup}
viewer.image.addBoxes([region],{style:{border:'2px solid white'}})
const note = document.createElement('button')
note.textContent = 'The cup of hemlock'
note.onclick = () => viewer.camera.fit(region, {padding:90})
viewer.popup({element:note, region, placement:'right', offset:12})`
    ),
  },
  ...mapExamples,
  ...journeyExamples,
  {
    group: 'Integration',
    id: 'mat',
    react: true,
    title: 'React containers',
    icon: 'layers',
    art: works.park,
    hint: 'Tilt the print inside its mount. The inner image rotates while the opening stays fixed.',
    alternate: standalone(
      'atlas, AtlasContainer, SingleImage',
      `const viewer = atlas(element)
const mount = new AtlasContainer({width:2020, height:1460, clip:true, style:{backgroundColor:'#fffdf6'}})
const opening = new AtlasContainer({x:80, y:80,width:1860,height:1300,clip:true})
const print = new AtlasContainer({width:1860,height:1300,rotation:-7, transformOrigin:'center'})
print.appendChild(new SingleImage({uri:'${park}',x:-330,y:-207,width:2520,height:1714}))
opening.appendChild(print)
mount.appendChild(opening)
viewer.world.appendChild(mount)

${angleControl('Print angle', -7, 15)}
angle.oninput = () => print.update({rotation:angle.valueAsNumber})`
    ),
    code: `import { AtlasAuto } from '@atlas-viewer/atlas/canvas'
import {useState} from 'react'

export function MountedPrint() {
  const [angle,setAngle] = useState(-7)
  return <>
  <input type="range" aria-label="Print angle" min={-15} max={15} value={angle}
    onChange={e=>setAngle(e.currentTarget.valueAsNumber)}/>
  <AtlasAuto height={500} width="100%">
    <container width={2020} height={1460} clip style={{backgroundColor:'#fffdf6'}}>
      <container x={80} y={80} width={1860} height={1300} clip>
        <container width={1860} height={1300} rotation={angle} transformOrigin="center">
          <world-image uri="${park}" display={{width:1959, height:1332}}
            target={{x:-330, y:-207, width:2520, height:1714}} />
        </container>
      </container>
    </container>
  </AtlasAuto>
  </>
}`,
  },
  {
    group: 'Integration',
    id: 'renderers',
    react: true,
    title: 'Rendering engines',
    icon: 'panels',
    art: works.wave,
    hint: 'Zoom into a detail, then switch renderers to compare the same view across three clipped panels.',
    alternate: `import { createRendererViewer } from '@atlas-viewer/atlas/renderers'
import { AtlasContainer, SingleImage } from '@atlas-viewer/atlas/scene'

const element = document.getElementById('viewer')
if (!element) throw new Error('Missing viewer element')
const viewer = createRendererViewer(element,{renderer:'canvas'})
// #region Three clipped details
const group = new AtlasContainer({width:2140,height:1120,clip:true})
const details = [[80,940],[880,180],[2100,1200]]
details.forEach(([left,top],i) => {
  const panel = new AtlasContainer({x:i*720,width:700,height:1120,clip:true})
  const crop = new AtlasContainer({width:700,height:1120,rotation:(i-1)*4,transformOrigin:'center'})
  crop.appendChild(new SingleImage({uri:'${wave}',x:-left,y:-top,width:3859,height:2594}))
  panel.appendChild(crop)
  group.appendChild(panel)
})
viewer.world.appendChild(group)
// #endregion

for(const renderer of /** @type {const} */ (['canvas','webgl','dom'])){
  const button = document.createElement('button')
  button.textContent = renderer
  button.onclick = () => viewer.setRenderer(renderer)
  element.before(button)
}`,
    code: `import { AtlasAuto } from '@atlas-viewer/atlas'
import { useState } from 'react'

const uri = '${wave}'
const size = {width:3859, height:2594}
const details = [[80,940],[880,180],[2100,1200]]

export function Triptych(){
  const engines=['canvas','webgl','dom'] as const
  const [renderer,setRenderer]=useState<typeof engines[number]>('canvas')
  return <>
  {engines.map(name=><button key={name} aria-pressed={renderer===name} onClick={()=>setRenderer(name)}>{name}</button>)}
  <AtlasAuto height={500} width="100%" renderer={renderer}>
    <container width={2140} height={1120} clip>
      {details.map(([left, top], i) =>
        <container key={left} x={i*720} width={700} height={1120} clip>
          <container width={700} height={1120} rotation={(i-1)*4} transformOrigin="center">
            <world-image uri={uri} display={size}
              target={{x:-left, y:-top, ...size}} />
          </container>
        </container>)}
    </container>
  </AtlasAuto>
  </>
}`,
  },
  {
    group: 'Integration',
    id: 'react',
    react: true,
    title: 'React viewer',
    art: works.park,
    icon: 'code',
    hint: 'A declarative scene that follows its container. Resize the window to see it adjust.',
    alternate: standalone(
      'atlas',
      `// The viewer follows its host's CSS size automatically.
const viewer = await atlas.image(element, '${park}')

// Call viewer.destroy() on unmount.`
    ),
    code: `import { AtlasAuto, AtlasImage } from '@atlas-viewer/atlas/canvas'

export function Study(){
  return <AtlasAuto width="100%" height={500}>
    <AtlasImage src="${park}"/>
  </AtlasAuto>
}`,
  },
  {
    group: 'Integration',
    id: 'density',
    title: '10,000 annotations',
    art: works.park,
    icon: 'grid',
    hint: 'Zoom into the grid. Each square is an individual Atlas box in one image layer.',
    alternate: `import { AtlasAuto, AtlasImage } from '@atlas-viewer/atlas/canvas'

const regions=Array.from({length:10000},(_,i)=>({
  x:i%100*19+35,y:Math.floor(i/100)*13+20,width:5,height:5
}))

export function Grid() {
  return <AtlasAuto width="100%" height={500}>
    <AtlasImage src="${park}">
      {regions.map((target,i)=><box key={i} target={target} style={{backgroundColor:'#fff'}}/>)}
    </AtlasImage>
  </AtlasAuto>
}`,
    code: `const viewer = await atlas.image(element,'${park}')
const regions=Array.from({length:10000},(_,i)=>({
  x:i%100*19+35,y:Math.floor(i/100)*13+20,width:5,height:5
}))
viewer.image.addBoxes(regions,{style:{backgroundColor:'#fff'}})`,
  },
] as const;
export type Example = (typeof examples)[number];
