import React from "react";

// Active scroll controls are scoped to a Reader instance and route key.
const resets=new WeakMap();
export function resetPageScroll(store,key){
 if(!store?.current||key==null)return;
 store.current[key]=0;
 resets.get(store)?.get(key)?.();
}

export function pageScrollKey(route,suffix=""){
  const key=route?.navKey??route?.name;
  return key==null?null:String(key)+(suffix?":"+suffix:"");
}

// Retain the requested position until native layout/content can actually
// reach it. A short initial layout or a zero offset on remount is not a
// user's scroll and must not erase the saved position.
export function usePageScroll(store,key,{list=false,initial=0,ready=true}={}){
  const ref=React.useRef(null);
  const saved=()=>Math.max(0,store?.current?.[key]??initial??0);
  const origin=React.useRef(saved());
  const pending=React.useRef(origin.current||null);
  const offset=React.useRef(origin.current);
  const size=React.useRef({viewport:0,content:0});
  const commanded=React.useRef(null);
  const readyRef=React.useRef(ready);readyRef.current=ready;
  const move=y=>{
    if(list)ref.current?.scrollToOffset?.({offset:y,animated:false});
    else ref.current?.scrollTo?.({y,animated:false});
  };
  const write=y=>{if(store?.current&&key!=null)store.current[key]=y};
  const restore=()=>{
    if(pending.current===null||!ref.current||!readyRef.current||!size.current.viewport||!size.current.content)return;
    const max=Math.max(0,size.current.content-size.current.viewport);
    const target=Math.min(pending.current,max);
    if(commanded.current!==target){commanded.current=target;move(target);}
  };
  const attach=React.useCallback(node=>{
    ref.current=node;
    if(node){
      origin.current=saved();
      pending.current=origin.current||null;
      offset.current=origin.current;
      size.current={viewport:0,content:0};
      commanded.current=null;
    }
  },[store,key]);
  const onLayout=e=>{size.current.viewport=e.nativeEvent.layout.height;restore()};
  const onContentSizeChange=(_,h)=>{size.current.content=h;restore()};
  const onScroll=e=>{
    const n=e.nativeEvent,y=Math.max(0,n.contentOffset.y);
    offset.current=y;
    if(pending.current!==null){
      if(Math.abs(y-pending.current)<=1){pending.current=null;write(y)}
      return;
    }
    write(y);
  };
  const onScrollBeginDrag=()=>{pending.current=null;write(offset.current)};
  const reset=()=>{pending.current=null;origin.current=offset.current=0;write(0);move(0)};
  React.useLayoutEffect(()=>{
    if(!store||key==null)return;
    let routes=resets.get(store);if(!routes){routes=new Map();resets.set(store,routes)}
    routes.set(key,reset);
    return ()=>{if(routes.get(key)===reset)routes.delete(key)};
  },[store,key,list]);
  React.useEffect(()=>{if(ready)restore()},[ready]);
  return {ref,offset,origin,pending,reset,props:{ref:attach,scrollEventThrottle:32,
    onLayout,onContentSizeChange,onScroll,onScrollBeginDrag,contentOffset:{x:0,y:origin.current}}};
}
