import React,{useCallback,useState} from "react";
import {Context,Label,Button} from "./ui";
import {Popup} from "./Popup";

// MainApp owns this in-memory state for its entire cold-start session.
// No persistence, network, AppState listener, or account/membership mutation.
export function useBetaParticipationReminder({beta,assigned,ready,themeReady}){
 const [dismissed,setDismissed]=useState(false);
 const dismiss=useCallback(()=>setDismissed(true),[]);
 const pending=!!beta&&assigned===true&&!dismissed;
 return {pending,visible:pending&&!!ready&&!!themeReady,dismiss};
}

export function BetaParticipationReminder({t,font,close}){
 return <Context.Provider value={{t,font}}>
  <Popup title="Earn Lifetime Premium" close={close}
    actions={<Button compact testID="beta-participation-dismiss" onPress={close}>I Understand</Button>}>
   <Label>Approved testers who apply by December 31, 2026, and actively participate in the beta may earn Lifetime Premium at no charge for the life of the app.</Label>
   <Label bold>Active participation means:</Label>
   <Label>• Regularly using the app and exploring its features.</Label>
   <Label>• Sharing meaningful feedback and reporting issues when encountered.</Label>
   <Label>Use Feedback &amp; Support in Manage to let us know what works, what needs improvement, or if something goes wrong.</Label>
   <Label bold>Registration, approval or installation alone does not qualify. Lifetime Premium is awarded after a review of beta participation.</Label>
  </Popup>
 </Context.Provider>;
}
