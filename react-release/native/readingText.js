import {listeningPosition,durationText} from '../port/core'
function listeningText(total,minutes,percent){
 const pos=listeningPosition(total,minutes,percent);
 return [pos.minutes==null?'':durationText(pos.minutes),pos.percent==null?'':pos.percent+'%'].filter(Boolean).join(' · ');
}
export {listeningText}