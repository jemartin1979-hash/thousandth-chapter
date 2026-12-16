import { pairGoals } from "./homeStats";
import React, { useState } from "react";
import { View, Animated, AccessibilityInfo, ScrollView } from "react-native";
import { Label, useApp, Button, ActionBar, fill } from "./ui";
export function restoreOrder(keys, s) {
  const left = new Set(keys),
    out = [];
  function add(key, column, rowStart) {
    if (!left.delete(key)) return;
    out.push({
      key,
      ...(rowStart && key.startsWith("tile:") ? { rowStart: true } : {}),
      column:
        key.startsWith("tile:") && [1, 2, 3].includes(column) ? column : 0,
    });
  }
  for (const item of s.homeLayout || [])
    add(item?.key, item?.column, item?.rowStart);
  for (const name of s.homeSummaryOrder || []) add("summary:" + name);
  for (const key of left) add(key);
  return out;
}
export function layoutRows(items) {
  let slots = [null, null, null],
    next = 0;
  const rows = [];
  function flush() {
    if (next) rows.push(slots);
    slots = [null, null, null];
    next = 0;
  }
  for (const item of items) {
    if (!item.key.startsWith("tile:")) {
      flush();
      rows.push(item);
      continue;
    }
    if (item.rowStart || next === 3 || (item.column && item.column <= next))
      flush();
    if (item.column) next = item.column - 1;
    slots[next++] = item;
  }
  flush();
  return rows;
}
export function placeTile(order, key, targetRow, column) {
  const rows = layoutRows(order);
  const dest = rows[targetRow];
  if (
    !Array.isArray(dest) ||
    !Number.isInteger(column) ||
    column < 0 ||
    column > 2
  )
    return order;
  const src = rows.find(
    (r) => Array.isArray(r) && r.some((item) => item?.key === key),
  );
  if (!src) return order;
  const i = src.findIndex((item) => item?.key === key);
  if (src === dest && i === column) return order;
  const item = src[i];
  src[i] = dest[column];
  dest[column] = item;
  return rows.flatMap((r) =>
    Array.isArray(r)
      ? r.flatMap((v, j) =>
          v
            ? [{ ...v, column: j + 1, rowStart: j === r.findIndex(Boolean) }]
            : [],
        )
      : [r],
  );
}
export function hitTile(boxes, x, y) {
  for (const [index, b] of boxes) {
    if (x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height)
      return { index, column: Math.floor((3 * (x - b.x)) / b.width) };
  }
  return null;
}
import { homeTileLabels } from "./rules";

export function moveHome(order, key, targetRow, column, below) {
  const rows = layoutRows(order);
  const target = rows[targetRow];
  if (!target || !order.some(x => x.key === key)) return order;
  if (key.startsWith("tile:") && Array.isArray(target))
    return placeTile(order, key, targetRow, column);
  if (target.key === key) return order;
  const group = Array.isArray(target) ? target.filter(Boolean) : [target];
  const next = order.filter(v => v.key !== key);
  const edge = below ? group.at(-1) : group[0];
  const at = next.indexOf(edge) + (below ? 1 : 0);
  next.splice(at, 0, {key, column: key.startsWith("tile:") ? column + 1 : 0});
  return next.every((x,i)=>x.key===order[i].key && x.column===order[i].column) ? order : next;
}

export function Layout({ children, before, blocked, onTouchHome }) {
  const { data, t, save, busy, guard, route, remember, homeEditor, scrollPositions } = useApp();
  const nodes = new Map();
  React.Children.forEach(children, c => { if (c) nodes.set(c.key, c); });
  const [selected, pick] = useState(null);
  const [history, update] = useState([]);
  const [hover, highlight] = useState(null);
  const [dragging, drag] = useState(false);
  const gesture = React.useRef(null);
  const boxes = React.useRef(new Map());
  const scroll = React.useRef(null);
  const frame = React.useRef(null);
  const scrollKey=route.navKey??route.name;
  const restore=React.useRef(scrollPositions?.current?.[scrollKey]||0);
  const offset = React.useRef(restore.current);
  const height = React.useRef(0);
  const editing = !!route.arranging;
  React.useEffect(()=>{
    if (!editing) {

      update([]);
      pick(null);
    }
  },[editing]);
  const order = history.at(-1) || restoreOrder([...nodes.keys()], data.settings);
  const rows = layoutRows(order);
  const index = order.findIndex(x => x.key === selected);
  const pending = React.useRef(null);
  const [motion, enable] = useState(false);
  const [wave] = useState(() => new Animated.Value(0));
  const [shift] = useState(() => new Animated.ValueXY());
  React.useEffect(()=>{
    let live=true;
    const sub=AccessibilityInfo?.addEventListener?.("reduceMotionChanged",v=>enable(!v));
    AccessibilityInfo?.isReduceMotionEnabled?.().then(v=>{if(live) enable(!v)});
    return ()=>{live=false;sub?.remove();clearTimeout(pending.current?.timer);clearInterval(gesture.current?.timer)};
  },[]);
  React.useEffect(()=>{
    if(!editing || !motion) return;
    const step=toValue=>Animated.timing(wave,{toValue,duration:115,useNativeDriver:true});
    const loop=Animated.loop(Animated.sequence([step(1),step(-1)]),{resetBeforeIteration:false});
    loop.start();
    return ()=>{loop.stop();wave.setValue(0)};
  },[editing,motion,wave]);
  function cancelHold(){
    clearTimeout(pending.current?.timer);
    pending.current=null;
  }
  function hold(key,e){
    cancelHold();
    if(homeEditor) return;
    if(busy || e.nativeEvent.touches?.length>1) return stop();
    blocked.current=editing;
    const {pageX:x,pageY:y}=e.nativeEvent;
    const lift=()=>{
      cancelHold();
      blocked.current=true;
      begin(key,{nativeEvent:{pageX:x,pageY:y}});
      if(!editing) remember({arranging:true});
    };
    if(editing) lift();
    else pending.current={key,x,y,timer:setTimeout(lift,480)};
  }
  function translate(g){
    if(g.point) shift.setValue({x:g.point.x-g.x,y:g.point.y-g.y+offset.current-g.start});
  }
  function stop() {
    cancelHold();
    shift.setValue({x:0,y:0});
    clearInterval(gesture.current?.timer);
    gesture.current = null;
    drag(false);
    highlight(null);
  }
  function reset() {
    stop();
    blocked.current=false;
    update([]);
    pick(null);
    guard.current = null;
    remember({arranging:false});
  }
  function record(next) {
    if (next === order || busy) return;
    update([...history, next]);
    guard.current = "dirty";
  }
  function change(delta) {
    if (index < 0 || index+delta < 0 || index+delta >= order.length) return;
    const next = order.slice();
    const item = next.splice(index,1)[0];
    next.splice(index+delta,0,{key:selected,column:delta ? 0 : item.column % 3 + 1});
    record(next);
  }
  function locate(g) {
    if (!g.frame || !g.point || g.point.y < g.frame.y || g.point.y > g.frame.y+g.frame.h) return null;
    const x = g.point.x - g.frame.x;
    const y = g.point.y - g.frame.y + offset.current;
    const hit = hitTile(boxes.current, x, y);
    if (!hit) return null;
    const box = boxes.current.get(hit.index);
    const pair=visible[hit.index]?.pair;
    const across=pair?.some(item=>item.key===g.key);
    return {...hit, below:across ? x>=box.x+box.width/2 : y >= box.y+box.height/2};
  }
  function begin(key,event) {
    if (busy) return;
    const {pageX:x,pageY:y} = event.nativeEvent;
    const g = {key, x, y, start:offset.current};
    gesture.current = g;
    pick(key);
    drag(true);
    frame.current?.measure?.((l,top,w,h,left,screenY)=>{
      if (gesture.current !== g) return;
      g.frame = {x:left,y:screenY,h};
      g.timer = setInterval(()=>{
        if (!g.point || gesture.current !== g) return;
        const py = g.point.y-screenY;
        const dy = py < 30 ? -10 : py > h-30 ? 10 : 0;
        if (!dy) return;
        const next = Math.max(0,Math.min(height.current-h,offset.current+dy));
        if (next === offset.current) return;
        scroll.current?.scrollTo({y:next,animated:false});
        offset.current = next;
        translate(g);
        highlight(locate(g));
      },40);
    });
  }
  function track(event,end=false) {
    const g=gesture.current;
    if (!g) {
      const p=pending.current, n=event.nativeEvent;
      if (!p) return;
      if (n.touches?.length>1) return cancelHold();
      const dx=n.pageX-p.x, dy=n.pageY-p.y;
      if (Math.hypot(dx,dy)>8) {
        clearTimeout(p.timer);
        return cancelHold();
      }
      if (end) cancelHold();
      return;
    }
    const {pageX:x,pageY:y,touches} = event.nativeEvent;
    if (touches?.length>1) return stop();
    if (g.point || Math.abs(x-g.x)+Math.abs(y-g.y)>5) g.point={x,y};
    translate(g);
    const hit=locate(g);
    if (!end) return highlight(hit);
    stop();
    if (hit && visible[hit.index]) {
      const entry=visible[hit.index];
      const dest=entry.pair ? entry.pair[hit.below?1:0] : entry;
      record(moveHome(order,g.key,rows.indexOf(dest),hit.column,hit.below));
    }
  }
  function name(key) {
    return key.startsWith("tile:") ? homeTileLabels[key.slice(5)] :
      ({"summary:streak":"Reading Streak","summary:reading":nodes.get(key)?.props.year+" Reading Challenge",
        "summary:physical":"Library Milestone"})[key] || nodes.get(key)?.props.title || key;
  }
  const visible=pairGoals(rows,data.settings,false);
  React.useEffect(()=>{if(busy) stop()},[busy]);
  return (
    <View style={fill}>
      <View testID="layout-frame" ref={frame} collapsable={false} style={fill}
        onTouchStartCapture={onTouchHome} onTouchMove={e=>track(e)} onTouchEnd={e=>track(e,true)} onTouchCancel={stop}>
        <ScrollView ref={scroll} scrollEnabled={!dragging} removeClippedSubviews={false}
          keyboardShouldPersistTaps="handled" onScrollBeginDrag={cancelHold}
          contentContainerStyle={{padding:5,gap:4,paddingBottom:40}}
          scrollEventThrottle={16} onScroll={e=>{offset.current=e.nativeEvent.contentOffset.y;if(scrollPositions)scrollPositions.current[scrollKey]=offset.current;}}
          onContentSizeChange={(_,h)=>{height.current=h;if(restore.current){scroll.current?.scrollTo?.({y:restore.current,animated:false});restore.current=0}}}>
          {before}
          {visible.map((entry,i)=>{
            const group=Array.isArray(entry);
            const items=entry.pair || (group ? entry : [entry]);
            const target=hover?.index===i;
            const slot=group && selected?.startsWith("tile:");
            const raised=dragging && items.some(v=>v?.key===selected);
            return (
              <View key={items.map(x=>x?.key||"-").join("|")} testID={"layout-row-"+i}
                onLayout={e=>boxes.current.set(i,e.nativeEvent.layout)}
                style={{zIndex:raised?10:0}}>
                <View testID={entry.pair?"paired-goals":group?"home-tiles":undefined}
                  style={{flexDirection:"row",gap:4}}>
                {items.map((item,j)=>{
                  const key=item?.key;
                  const chosen=key && key===selected;
                  const lifted=chosen && dragging;
                  const angle=(i+j)%2?1:-1;
                  const tilt=wave.interpolate({inputRange:[-1,1],outputRange:[-angle+"deg",angle+"deg"]});
                  return (
                    <Animated.View key={key||j} style={{...fill,zIndex:lifted?2:0,
                      opacity:lifted?0.87:1,transform:lifted?[...shift.getTranslateTransform(),{scale:1.025}]:editing?[{rotate:tilt}]:[]}}>
                      {key && <View testID={"home-item-"+key}
                        accessible={editing} accessibilityRole={editing?"button":undefined}
                        accessibilityLabel={editing?"Drag "+name(key):undefined}
                        accessibilityState={editing?{selected:!!chosen}:undefined}
                        onAccessibilityTap={editing?()=>pick(key):undefined}
                        onTouchStart={e=>hold(key,e)} style={{flexGrow:1}}>
                        <View pointerEvents={editing?"none":"auto"} style={{flexGrow:1}}>
                          {React.cloneElement(nodes.get(key),{compact:!!entry.pair,blocked})}
                        </View>
                      </View>}
                      {editing && <View pointerEvents="none" style={{position:"absolute",inset:0,borderRadius:12,
                        borderWidth:chosen||target&&slot&&hover.column===j?2:1,
                        borderColor:target&&slot&&hover.column===j?t.gold:chosen?t.green:t.border}}/>}
                    </Animated.View>
                  );
                })}
                </View>
                {target&&!slot && <View pointerEvents="none" style={{position:"absolute",left:0,right:0,
                  [hover.below?"bottom":"top"]:-5,height:4,backgroundColor:t.green}}/>}
              </View>
            );
          })}
        </ScrollView>
      </View>
      {editing && <>
      <ActionBar>
        <Button small accessibilityLabel="Move Earlier" disabled={busy||index<=0} onPress={()=>change(-1)}>↑</Button>
        <Button small accessibilityLabel="Move Later" disabled={busy||index<0||index===order.length-1} onPress={()=>change(1)}>↓</Button>
        {index>=0 && selected.startsWith("tile:") &&
          <Button small disabled={busy} onPress={()=>change(0)}>Column {order[index].column||"Auto"}</Button>}
        <Button small disabled={busy||!history.length} onPress={()=>{
          update(history.slice(0,-1)); if(history.length===1) guard.current=null;
        }}>Undo</Button>
        <Button small tone="soft" disabled={busy} onPress={reset}>Cancel</Button>
        <Button small tone="save" disabled={busy} onPress={async()=>{
          if(!history.length) return reset();
          const ok=await save(d=>{
            const active=new Set(order.map(x=>x.key));
            const hidden=(d.settings.homeLayout||[]).filter(x=>x?.key&&!active.has(x.key));
            d.settings.homeLayout=[...order,...hidden];
          });
          if(ok!==false) reset();
        }}>Done</Button>
      </ActionBar></>}
    </View>
  );
}
