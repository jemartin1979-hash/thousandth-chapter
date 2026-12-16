// The Home reading-streak "Log Reading" pill is the ordinary action baseline.
// Intentional semantic colors and selected-state differentiation are retained.
function actionColors(t,tone,selected) {
  if(tone==="save")return {fg:"#ffffff",bg:"#246b48"};
  if(tone==="danger")return {fg:"#ffffff",bg:"#a62a39"};
  if(tone==="mutedDanger")return {fg:t.negative,bg:t.negative+"15"};
  if(tone==="plain")return {fg:t.ink,bg:"transparent"};
  return {fg:t.actionInk??t.ink,bg:t.action??t.green+"20"};
}
function pillStyle(t,{tone,selected,disabled,pressed,icon}={}){
 const {fg,bg}=actionColors(t,tone,selected);
 return {minHeight:26,borderRadius:13,justifyContent:"center",alignItems:"center",
   flexDirection:icon?"row":"column",gap:icon?3:0,paddingHorizontal:8,paddingVertical:2,
   backgroundColor:bg,opacity:disabled?.45:pressed?.65:1,
   borderWidth:1,borderColor:selected===true?fg:"transparent"};
}
function pillText(t,tone){return {color:actionColors(t,tone).fg,fontSize:13,lineHeight:16,includeFontPadding:false,fontWeight:"600",textAlign:"center",flexShrink:1};}
module.exports={actionColors,pillStyle,pillText};
