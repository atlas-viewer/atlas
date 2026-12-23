const art = {
  title: 'Middle-earth',
  artist: 'Jean Tinland',
  date: '22,800 × 15,600',
  id: 'middle-earth',
  url: './middle-earth/image/info.json',
};
const routeData = (jsx: boolean) => `let text=''
// #region Read the annotated paths from this manifest
const manifest=await fetch('./middle-earth/manifest.json'${jsx ? ', {signal}' : ''}).then(r=>r.json())
const pages${
  jsx ? ': {items: {target: string | {selector:{value:string}}, body?: {value:string}}[]}[]' : ''
}=manifest.items[0].annotations
// Each film has a polyline and a set of notes in the same image coordinates.
const points=pages.flatMap(page=>{
  const [route,...notes]=page.items
  if(typeof route.target==='string') return []
  const svg=route.target.selector.value
  const line=new DOMParser().parseFromString(svg,'image/svg+xml').querySelector('polyline')
  return (line?.getAttribute('points')||'').split(' ').map(pair=>{
    const [x,y]=pair.split(',').map(Number)
    const note=notes.find(item=>{
      if(typeof item.target!=='string')return false
      const [left,top,w,h]=item.target.split('#xywh=')[1].split(',').map(Number)
      return x===left+w/2 && y===top+h/2
    })
    if(note?.body) text=note.body.value
    return {x,y,caption:text,hold:note?2800:0}
  })
})
// #endregion
const stops=points.map(({x,y,caption,hold})=>({
 region:{x:x-1500,y:y-950,width:3000,height:1900},data:caption,hold,duration:950
}))`;
const tourCode = `${routeData(false)}
const tour=viewer.camera.tour(stops,{interpolation:'path'})
const caption=document.createElement('output')
caption.style.cssText='position:absolute;bottom:12px;left:12px;background:white;padding:10px;max-width:280px;pointer-events:none'
element.append(caption)
viewer.onDestroy(tour.subscribe(({chapter})=>{
  caption.textContent=String(chapter.data ?? '')
}))
viewer.onDestroy(()=>caption.remove())
await tour.play({approach:1000})`;
const load = "const viewer=await atlas.iiif(element,'./middle-earth/image/info.json')";
export const journeyExamples = [
  {
    group: 'Maps',
    id: 'middle-earth',
    title: 'Middle-earth',
    icon: 'map',
    art,
    hint: 'Explore a 356-megapixel map served entirely from static IIIF Image API level 0 tiles.',
    code: load,
    alternate: `import { AtlasAuto, ImageService } from '@atlas-viewer/atlas/canvas'
export function MiddleEarth(){
return <AtlasAuto width="100%" height={520}><ImageService id="./middle-earth/image/info.json" /></AtlasAuto>
}`,
  },
  {
    group: 'Maps',
    id: 'frodo',
    title: 'Frodo’s journey',
    icon: 'route',
    art,
    hint: 'Follow the Ring across three films. Play the journey, scrub along the path or select a stop on the map.',
    code: load + '\n' + tourCode,
    alternate: `import { useEffect, useState } from 'react'
import { AtlasAuto, ImageService, Marker, Path, useCamera, useCameraTour, useTourState } from '@atlas-viewer/atlas/canvas'

export function Journey(){
 const camera=useCamera()
 const route=useRoute()
 const tour=useCameraTour(camera,route?.stops,{interpolation:'path'})
 const caption=useTourState(tour,s=>s.chapter.data)
 const playing=useTourState(tour,s=>s.playing)

 return <>
  <AtlasAuto camera={camera} width="100%" height="calc(100dvh - 90px)">
    <ImageService id="./middle-earth/image/info.json"/>
    {route && <Path points={route.points} stroke="#692e51" strokeWidth={3}/>}
    {tour && <Marker tour={tour}><span style={{fontSize:24,color:'#f2ac12'}}>◉</span></Marker>}
  </AtlasAuto>
  <div style={{display:"flex",gap:12,alignItems:"center",padding:12}}>
  <button disabled={!tour} onClick={()=>playing?tour?.pause():tour?.play({approach:1000})}>{playing?'Pause':'Play'}</button>
  <output>{caption}</output>
  </div>
 </>
}

function useRoute(){
 const [route,setRoute]=useState<Awaited<ReturnType<typeof loadRoute>>>()
 useEffect(()=>{
   const controller=new AbortController()
   loadRoute(controller.signal).then(setRoute).catch(error=>{if(!controller.signal.aborted)console.error(error)})
   return ()=>controller.abort()
 },[])
 return route
}
async function loadRoute(signal:AbortSignal){
 ${routeData(true)}
 return {points,stops}
}`,
  },
] as const;
