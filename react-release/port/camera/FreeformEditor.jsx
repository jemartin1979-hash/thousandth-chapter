import React,{useRef,useState} from 'react';
import {View,Text,Pressable,Platform} from 'react-native';
import PhotoPreview from './PhotoPreview';
import NativeCropOutline from './NativeCropOutline';
import Svg,{Polygon,Circle,Path} from 'react-native-svg';
import {MAX_POINTS,insertPoint,movePoint,removePoint} from './freeform';
export default function FreeformEditor({image,points,change,accent,disabled}){
 const ios=Platform.OS==="ios";
 const [box,size]=useState({width:ios?0:1,height:ios?0:1}),[selected,select]=useState(0),drag=useRef(null);
 const scale=Math.min(Math.max(1,box.width-20)/image.width,Math.max(1,box.height-20)/image.height),w=image.width*scale,h=image.height*scale;
 const point=Math.min(selected,points.length-1);
 const button=(label,action,off)=><Pressable accessibilityRole="button" onPress={action} disabled={disabled||off} hitSlop={7} style={{backgroundColor:accent,borderRadius:13,paddingHorizontal:8,paddingVertical:3,minHeight:26,justifyContent:'center',opacity:disabled||off?.5:1}}><Text style={{color:'white',fontWeight:'600',fontSize:13,lineHeight:16}}>{label}</Text></Pressable>;
 return <View style={{flex:1,minHeight:0,gap:5}}>
  <Text style={{color:'white',textAlign:'center'}}>Tap a point to select it, drag to adjust. Add a point after the selected point.</Text>
  <View style={{flex:1,minHeight:0,minWidth:0,overflow:'hidden',alignItems:'center',justifyContent:'center'}} testID="freeform-crop-viewport" onLayout={e=>size(e.nativeEvent.layout)}>
   {(!ios||(box.width>20&&box.height>20))&&<View collapsable={false} style={{width:w,height:h,touchAction:'none'}} onStartShouldSetResponder={()=>!disabled} onMoveShouldSetResponder={()=>!disabled}
    onResponderGrant={e=>{const {locationX:x,locationY:y,pageX,pageY}=e.nativeEvent;let best=32,index=-1;points.forEach((p,i)=>{const d=Math.hypot(p.x*w-x,p.y*h-y);if(d<best){index=i;best=d}});drag.current=null;if(index>=0){select(index);drag.current={index,pageX,pageY,x:points[index].x,y:points[index].y}}}}
    onResponderMove={e=>{if(disabled||!drag.current)return;const d=drag.current;change(movePoint(points,d.index,d.x+(e.nativeEvent.pageX-d.pageX)/w,d.y+(e.nativeEvent.pageY-d.pageY)/h))}}
    onResponderRelease={()=>drag.current=null} onResponderTerminate={()=>drag.current=null}>
    {ios?<View pointerEvents="none" collapsable={false} testID="ios-crop-photo-surface" style={{position:"absolute",left:0,top:0,width:w,height:h}}>
      <PhotoPreview image={image} freshCrop={{width:w,height:h}} style={{flex:1,width:w,height:h}}/>
    </View>:<PhotoPreview image={image} style={{width:w,height:h}}/>}
    {ios?<NativeCropOutline points={points} width={w} height={h} selected={point}/>:<Svg pointerEvents="none" width={w} height={h} style={{position:'absolute',top:0,left:0}}>
     {Platform.OS!=="ios"&&<Path fill="#00000080" fillRule="evenodd" d={`M0 0H${w}V${h}H0Z M`+points.map(p=>[p.x*w,p.y*h].join(' ')).join('L')+'Z'}/>} 
     <Polygon points={points.map(p=>[p.x*w,p.y*h].join(',')).join(' ')} stroke="#ffd478" strokeWidth={2} fill="transparent"/>
     {points.map((p,i)=><Circle key={i} cx={p.x*w} cy={p.y*h} r={i===point?9:6} fill={i===point?'#ffd478':'white'} stroke="black"/>)}
    </Svg>}
   </View>}
  </View>
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:5,alignItems:'center',justifyContent:'center'}}>
   {button('Previous point',()=>select((point+points.length-1)%points.length),false)}
   {button('Next point',()=>select((point+1)%points.length),false)}
   {button('Add point',()=>{const next=insertPoint(points,point);if(next!==points){change(next);select(point+1)}},points.length>=MAX_POINTS)}
   {button('Remove point',()=>{const next=removePoint(points,point);if(next!==points){change(next);select(Math.max(0,point-1))}},points.length<=3)}
  </View>
  <Text style={{color:'white',textAlign:'center'}}>Point {point+1} of {points.length} · outside outline is transparent</Text>
 </View>;
}
