import { chart, controlPoints, frame, mask, sailings, stops } from './harbor';
const common = `const frame = ${JSON.stringify(frame)}
`;
const overlay = (tsx: boolean) => `// #region Historic chart and control points
const service = ${JSON.stringify(chart)}
const points = [
${controlPoints
  .map(({ image, map }) => '  { image: ' + JSON.stringify(image) + ', map: ' + JSON.stringify(map) + ' },')
  .join('\n')}
]
${tsx ? '' : '/** @type {[number,number][]} */\n'}const mask${tsx ? ': [number,number][]' : ''} = ${JSON.stringify(
  mask
)}
// #endregion`;
const paths = (tsx: boolean) => `// #region Ports and GeoJSON routes
const ports = ${JSON.stringify(stops, null, 2).replace(
  /\{\s+"name": (.*?),\s+"lng": (.*?),\s+"lat": (.*?)\s+\}/g,
  '{ name: $1, lng: $2, lat: $3 }'
)}
${tsx ? '' : "/** @type {import('@atlas-viewer/atlas/map').MapGeoJSONFeatureCollection} */\n"}const landings${
  tsx ? ': MapGeoJSONFeatureCollection' : ''
} = {
  type: 'FeatureCollection',
  features: ports.map(({ name, lng, lat }) => ({
    type: 'Feature', id: name,
    geometry: { type: 'Point', coordinates: [lng, lat] }
  }))
}
${
  tsx
    ? ''
    : "/** @type {import('@atlas-viewer/atlas/map').MapGeoJSONFeatureCollection<import('@atlas-viewer/atlas/map').GeoJSONLineString>} */\n"
}const routes${tsx ? ': MapGeoJSONFeatureCollection<GeoJSONLineString>' : ''} = ${JSON.stringify(
  sailings,
  null,
  2
).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, '[$1, $2]')}
// #endregion`;

const baseMap = `import {createMap} from '@atlas-viewer/atlas/map'

${common}
const element = document.getElementById('viewer')
if(!element) throw new Error('Missing viewer element')
const map = createMap(element, {
  ...frame, scaleBar:true, tiles:{minZoom:10,maxZoom:18}
})`;

export const mapExamples = [
  {
    group: 'Maps',
    id: 'harbor',
    react: true,
    title: 'Historic overlay',
    icon: 'map',
    art: {
      title: 'Map showing routes of the Winthrop Steamboat Co.',
      artist: 'Digital Commonwealth',
      date: 'Boston Harbor',
      id: 'harbor',
    },
    hint: 'Fade the historic sheet to see how the shoreline changed around East Boston and Winthrop.',
    alternate: `${baseMap}
${overlay(false)}
const chart = map.addWarpedImage({service,controlPoints:points,resourceMask:mask,opacity:0.9})
const fade = document.createElement('input')
fade.type = 'range'
fade.setAttribute('aria-label','Chart opacity')
fade.value = '90'
fade.oninput = () => chart.setOpacity(fade.valueAsNumber/100)
element.after(fade)`,
    code: `import { AtlasAuto, MapObject, MapAttribution, MapTileLayer, MapWarpedImage } from '@atlas-viewer/atlas'

${common}
${overlay(true)}

export const Harbor = ({ opacity = 0.9 }) => (
  <AtlasAuto width="100%" height={540} homeCover
    htmlChildren={<MapAttribution/>}>
    <MapObject {...frame}>
      <MapTileLayer minZoom={10} maxZoom={18} renderOptions={{prefetchRadius:0,renderSmallestFallback:false}}/>
      <MapWarpedImage service={service} controlPoints={points}
        resourceMask={mask} opacity={opacity}/>
    </MapObject>
  </AtlasAuto>
)`,
  },
  {
    group: 'Maps',
    id: 'sailings',
    react: true,
    title: 'GeoJSON routes',
    icon: 'route',
    art: {
      title: 'Steamboat routes across Boston Harbor',
      artist: 'Paths traced from the Winthrop sheet',
      date: 'Approximate',
      id: 'sailings',
    },
    hint: 'Follow the steamboat from Boston to Winthrop. Hide the route lines to travel over the street map alone.',
    alternate: `${baseMap}
${paths(false)}
const lines = map.addGeoJSON(routes, {lineStyle:{borderColor:'#a33820',borderWidth:'4',borderStyle:'solid'}})
map.addGeoJSON(landings, {markerSize:15,onFeatureClick:feature=>{
  const port = ports.find(p=>p.name===feature?.id)
  if(port) map.camera.focus(port,{spanMetres:1700})
}})
const route = map.camera.route(routes.features[0].geometry,{spanMetres:2100})
const button = (label, action) => {
  const button = document.createElement('button')
  button.textContent = label
  button.onclick = action
  element.before(button)
}
button('Play route',()=>route.play({duration:14500,approach:1100}))
button('Pause',()=>route.pause())
button('Toggle lines',()=>lines.setVisible(!lines.visible))`,
    code: `import { useEffect, useMemo, useState } from 'react'
import { AtlasAuto, MapObject, MapAttribution, MapTileLayer, MapGeoJSON,
  type MapCamera, MapScaleBar, Marker, useTourState,
  type GeoJSONLineString, type MapGeoJSONFeatureCollection } from '@atlas-viewer/atlas'

${common}
${paths(true)}

export function Sailings() {
  const [visible, show] = useState(true)
  const [map, setMap] = useState<MapCamera | null>(null)
  const route = useMemo(() => map?.route(routes.features[0].geometry, {spanMetres:2100}), [map])
  useEffect(() => () => route?.pause(), [route])
  const status = useTourState(route, ({playing, progress}) =>
    playing ? 'playing' : progress > 0 && progress < 1 ? 'paused' : 'idle'
  )
  function visit(id: unknown) {
    const port = ports.find(p => p.name === id)
    if (port) map?.focus(port,{spanMetres:1700})
  }
  function toggleRoute(){
    if(status === 'playing') route?.pause()
    else void route?.play({duration:14500,approach:1100})
  }
  return <>
    <button disabled={!route} onClick={toggleRoute}>
      {status === 'playing' ? 'Pause' : status === 'paused' ? 'Resume' : 'Play route'}
    </button>
    <label><input type="checkbox" checked={visible}
      onChange={e => show(e.currentTarget.checked)} />Show lines</label>
    <AtlasAuto width="100%" height={540} homeCover
      htmlChildren={<MapAttribution/>}>
      <MapObject {...frame} cameraRef={setMap}>
        <MapScaleBar/>
        <MapTileLayer minZoom={10} maxZoom={18}
          renderOptions={{prefetchRadius: 0, renderSmallestFallback: false}}/>
        {visible && <MapGeoJSON data={routes} strokeWidthUnit="screen"
          lineStyle={{borderColor:'#a33820',borderWidth:'4',borderStyle:'solid'}}
          onFeatureClick={feature => visit(feature?.id)}/>}
        <MapGeoJSON data={landings} markerSize={15} markerSizeUnit="screen"
          onFeatureClick={(feature, event) => {
            event.stopPropagation()
            visit(feature?.id)
          }}/>
      </MapObject>
      {route && status !== 'idle' && (
        <Marker tour={route}>
          <div aria-hidden="true" style={{width:14,height:14,borderRadius:'50%',background:'#a33820',border:'2px solid white'}}/>
        </Marker>
      )}
    </AtlasAuto>
  </>
}`,
  },
] as const;
