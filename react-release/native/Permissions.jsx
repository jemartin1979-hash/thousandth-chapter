import {userError} from "../port/userError";
import {StatusBadge} from "./Symbols";
import {homeRowLabels} from "./rules";
import {sharedRowScope} from "./ranking";
import React,{useState,useEffect} from "react";
import {View,Alert,Pressable,Image} from "react-native";
import {Body,useApp,Button,Label,Field,Toggle,Card,wrap,row,fill} from "./ui";
import {Popup} from "./Popup";
import {Rocker} from "./Preferences";
import {profilePhotoValid} from "./profileRules";
import {shareChoices} from "./connectionOptions";
import {readConnection,invalidateConnections,previewRows,previewChange,invite,lists,changePermission} from "./sharing";

function Lists({value,set}){
 const {t}=useApp();
 return <>{shareChoices.map(([key,title])=><View key={key} style={{...row,minHeight:32,borderBottomWidth:1,borderColor:t.line}}><Label style={{...fill,fontSize:14}}>{title}</Label><Rocker label={title} on={value.includes(key)} set={v=>set(lists(v?[...value,key]:value.filter(k=>k!==key)))}/></View>)}{!value.length&&<Label>Choose at least one list.</Label>}</>
}
const options={
 Access:[["accepted","Allow Access"],["paused","Temporarily Revoke Access"],["revoke","Permanently Revoke Access"]],
 Contribute:[["contributor","Allow Contributions"],["viewer","Do Not Allow Contributions"]],
 Borrowing:[[true,"Allow Borrowing"],[false,"Do Not Allow Borrowing"]]
};
const modes=["Edit","Access","Contribute","Borrowing"];
const deliveryStatus=r=>r.resend?"Resend drafted":r.local?"Unsent":({sent:"Email sent",skipped:"Email skipped",sending:"Sending email…",limited:"Delivery limited",rateLimited:"Delivery limited"}[r.emailStatus]||"Delivery unconfirmed");
const miniIcons={"Borrowing & Lending":"books","Refresh":"refresh","Invite":"plus","Edit":"edit","Access":"shield","Contribute":"hand","Borrowing":"books","Accept":"check","Decline":"close","Open In Library":"books","Share My Library Back":"return","Remove Connection":"unlink","Resend Email":"mail","Remove Invitation":"trash","Undo Draft":"undo"};
const redMini=new Set(["Decline","Remove Connection","Remove Invitation"]);
function Mini({children,onPress,disabled,selected,label,tight=false}){
  return <Button compact tight={tight} testID="sharing-action" tone={redMini.has(children)?"mutedDanger":children==="Accept"?"save":"soft"}
    icon={miniIcons[children]} onPress={onPress} disabled={disabled} selected={selected} accessibilityLabel={label}>{children}</Button>;
}
export function Connections(){
 const {data,account,open,save,guard,busy,t,sharingDelivery}=useApp();
 const [remote,set]=useState([]),[message,info]=useState("Loading connections…"),[refresh,reload]=useState(0),[editor,edit]=useState(null),[identity,identify]=useState(null),[working,wait]=useState(false),[showRemoved,removed]=useState(false);
 useEffect(()=>{let live=true;info("Loading connections…");
 readConnection(account,{action:"list"}).then(result=>{if(!Array.isArray(result?.connections))throw Error("Unable to read connections.");if(live){set(result.connections);info("")}}).catch(e=>{if(live){set([]);info(userError(e))}});return()=>{live=false}},[account,refresh]);
 const rows=previewRows(remote,data),visible=rows.filter(r=>!r.hidden||showRemoved);
 const dirty=!!editor&&JSON.stringify(editor.initial)!==JSON.stringify(editor.value);
 guard.current=dirty?"dirty":null;
 const create=(email="")=>{const initial={email,collections:["owned"]};edit({mode:"Invite",value:initial,initial,fixed:!!email})};
 async function submitLive(request){wait(true);try{await sharingDelivery(request);edit(null);reload(v=>v+1);return true}catch(e){Alert.alert("Sharing & Invitations",userError(e));return false}finally{wait(false)}}
 async function change(item,mode,value){
  if(sharingDelivery&&!item.local){try{changePermission(item,mode,value)}catch(e){return Alert.alert("Sharing & Invitations",userError(e))}const map={Edit:["editCollections",{collections:lists(value)}],Access:value==="revoke"?["revoke",{}]:["setAccess",{status:value}],Contribute:["editRole",{role:value}],Borrowing:["editBorrowing",{allowed:value}],remove:["revoke",{}],cancel:["revoke",{}]};
   const [action,args]=map[mode]||[mode,{}];await submitLive({action,id:item.id,...args});
  }else if(await save(d=>previewChange(d,item,mode,value)))edit(null);
 }
 const confirm=(title,fn)=>Alert.alert(title,sharingDelivery?"This updates the connection.":"This change remains unsent.",[{text:"Cancel"},{text:"Confirm",onPress:fn}]);
 const begin=(r,mode)=>{const initial={Edit:lists(r.collections),Access:r.status,Contribute:r.role||"viewer",Borrowing:!!r.borrowingAllowed}[mode];edit({mode,item:r,value:initial,initial})};
 const mode=editor?.mode,item=editor?.item,value=editor?.value,invitation=mode==="Invite",inventory=item?.collections?.includes("owned");
 const invalid=invitation?!value?.email.trim()||!value?.collections.length:mode==="Edit"&&!value?.length;
 const update=value=>edit({...editor,value});
 async function apply(){
  if(invitation){
   if(sharingDelivery){try{invite({},value.email,value.collections,account.email,rows)}catch(e){return Alert.alert("Invitation",userError(e))}await submitLive({action:"invite",email:value.email.trim().toLowerCase(),collections:lists(value.collections)})}
   else if(await save(d=>invite(d,value.email,value.collections,account.email,rows)))edit(null);
  }else if(value==="revoke")confirm("Permanently remove access?",()=>change(item,mode,value));
  else await change(item,mode,value);
 }
 return <><Body compact>
 <View style={{...row,gap:5}}><Mini onPress={()=>open("Borrowing & Lending")}>Borrowing &amp; Lending</Mini><View style={fill}/><Mini disabled={working||message==="Loading connections…"} onPress={()=>{invalidateConnections(account);reload(v=>v+1)}}>Refresh</Mini></View>
 {!!message&&<Label style={{fontSize:12}}>{message}</Label>}
 {!sharingDelivery&&<Label style={{fontSize:12}}>Invitations and permission changes remain unsent.</Label>}
 {["outgoing","incoming"].map(direction=>{
  const incoming=direction==="incoming",group=visible.filter(r=>r.direction===direction);
  return <Card key={direction} compact gap={4}>
   <View style={{...row,gap:5}}><Label bold style={{...fill,fontSize:14}}>{incoming?"Libraries Shared With Me":"Users With Access To My Library"}</Label>{!incoming&&<Mini onPress={()=>create()} label="Connect to My Library">Invite</Mini>}</View>
   {!group.length&&!message&&<Label style={{fontSize:13}}>No connections yet.</Label>}
   {group.map(r=>{
    const email=incoming?r.ownerEmail:r.recipientEmail,name=[r.profile?.firstName,r.profile?.lastName].filter(Boolean).join(" ")||email||r.libraryName||"Reader",pending=r.status==="pending",local=!!Object.keys(r.patch).length,active=["accepted","paused"].includes(r.status);
    const initials=name.split(/[ @._-]/).filter(Boolean).slice(0,2).map(x=>x[0]?.toUpperCase()).join("");
    const accessText=[r.role==="contributor"?"Contributor":"Viewer",r.borrowingAllowed?"Borrowing allowed":"",local||r.local?"Draft":"",!incoming&&pending?deliveryStatus(r):""].filter(Boolean).join(" · ");
    const listText=shareChoices.filter(([k])=>r.collections?.includes(k)).map(([,v])=>v).join(", ");
    return <View key={r.key} style={{gap:3,borderTopWidth:1,borderColor:t.line,paddingTop:5}}>
     <View style={{...row,gap:7}}>
      {profilePhotoValid(r.profile?.photo)?<View style={{width:32,height:32,borderRadius:16,overflow:"hidden"}}><Image source={{uri:r.profile.photo}} resizeMode="cover" style={{width:32,height:32,borderRadius:16}}/></View>:<View style={{width:32,height:32,borderRadius:16,backgroundColor:t.line,alignItems:"center",justifyContent:"center"}}><Label bold>{initials}</Label></View>}
      <Pressable style={fill} accessibilityRole="button" onPress={()=>identify({name,email,libraryName:r.libraryName})}><Label bold numberOfLines={1} style={{fontSize:14}}>{name}</Label>{incoming&&!!r.libraryName&&<Label numberOfLines={1} style={{fontSize:12}}>{r.libraryName}</Label>}{!!email&&email!==name&&<Label numberOfLines={1} style={{fontSize:12}}>{email}</Label>}</Pressable>
      <StatusBadge status={r.hidden?"Removed":r.status==="accepted"&&!local?"Connected":r.status}/>
     </View>
     <Label style={{fontSize:11,lineHeight:15}}>{pending?accessText:[accessText,listText].filter(Boolean).join(" · ")}</Label>
     {pending&&!!listText&&<Label style={{fontSize:11,lineHeight:15}}>{listText}</Label>}
     {!r.hidden&&<View style={{...wrap,gap:4}}>
      {incoming&&pending&&<><Mini onPress={()=>change(r,"accept")}>Accept</Mini><Mini onPress={()=>confirm("Decline this invitation?",()=>change(r,"decline"))}>Decline</Mini></>}
      {r.canOpen&&<Mini onPress={()=>open("Library",{filters:{source:r.id}})}>Open In Library</Mini>}
      {incoming&&r.status==="accepted"&&<>{!r.canOpen&&<Label style={{fontSize:12}}>Access not yet granted.</Label>}{email&&!rows.some(c=>c.direction==="outgoing"&&["pending","accepted","paused"].includes(c.status)&&c.recipientEmail?.toLowerCase()===email.toLowerCase())&&<Mini onPress={()=>create(email)}>Share My Library Back</Mini>}<Mini onPress={()=>confirm("Remove this connection?",()=>change(r,"leave"))}>Remove Connection</Mini></>}
      {!incoming&&pending&&!r.local&&<Mini disabled={r.resend} onPress={()=>change(r,"resend")}>Resend Email</Mini>}
      {!incoming&&!active&&<Mini onPress={()=>confirm("Remove this invitation?",()=>change(r,"remove"))}>Remove Invitation</Mini>}
      {!incoming&&active&&modes.map(m=><View key={m} style={{flexGrow:1,flexShrink:1,minWidth:0}}><Mini tight disabled={r.status==="paused"&&m!=="Access"} onPress={()=>begin(r,m)}>{m}</Mini></View>)}
     </View>}
     {local&&<View style={{alignItems:"flex-end"}}><Mini onPress={()=>save(d=>delete d.connectionDrafts[r.key])}>Undo Draft</Mini></View>}
    </View>
   })}
   {!incoming&&rows.some(r=>r.direction==="outgoing"&&r.hidden)&&<Mini onPress={()=>removed(v=>!v)}>{showRemoved?"Hide Removed Invitations":"Show Removed Invitations"}</Mini>}
  </Card>
 })}
 </Body>
 {editor&&<Popup title={invitation?"Connect to My Library":mode==="Edit"?"Edit Shared Lists":mode} close={()=>edit(null)} keyboard={invitation} actions={<><Button compact tone={value==="revoke"?"danger":"save"} disabled={busy||working||invalid||(!invitation&&!dirty)} onPress={apply}>{invitation?sharingDelivery?"Send Invitation":"Save Invitation Draft":"Apply"}</Button><Button compact tone="soft" disabled={working} onPress={()=>edit(null)}>Close</Button></>}>
 {invitation?<><Field title="Email of the Registered User" value={value.email} editable={!editor.fixed} autoCapitalize="none" maxLength={254} keyboardType="email-address" set={email=>update({...value,email})}/><Label bold>Collections to Share</Label><Lists value={value.collections} set={collections=>update({...value,collections})}/><Label style={{fontSize:12}}>Invitations expire after seven days. Notes, ratings, valuations and private photos are not shared.</Label></>:<><Label bold>{item.recipientEmail}</Label><Label style={{fontSize:12}}>{{Edit:"Removing Inventory also disables borrowing.",Access:"Pausing preserves lists and permissions.",Contribute:"Contributors can correct shared book details.",Borrowing:inventory?"Existing loans stay unchanged.":"Share Inventory before allowing borrowing."}[mode]}</Label>{mode==="Edit"?<Lists value={value} set={update}/>:options[mode].map(([k,label])=><Pressable key={String(k)} accessibilityRole="radio" accessibilityState={{checked:k===value}} disabled={mode==="Borrowing"&&k&&!inventory} onPress={()=>update(k)} style={{...row,minHeight:34,paddingHorizontal:7,borderRadius:7,backgroundColor:k===value?t.line:"transparent",opacity:mode==="Borrowing"&&k&&!inventory ? .4 : 1}}><Label style={fill} bold={k===value}>{label}</Label>{k===value&&<Label bold>✓</Label>}</Pressable>)}</>}
 </Popup>}
 {identity&&<Popup title={identity.name} close={()=>identify(null)} dismissAnywhere>{!!identity.email&&<Label>{identity.email}</Label>}{!!identity.libraryName&&<Label>{identity.libraryName}</Label>}</Popup>}
 </>
}
export function SharedChoices({ sliders, change }) {
  const { data, account } = useApp();
  const [rows, set] = useState(null);
  const [message, info] = useState("");
  const [loading, wait] = useState(false);
  const mount = React.useRef(true);
  useEffect(() => {
    mount.current = true;
    return () => {
      mount.current = false;
    };
  }, []);
  async function load() {
    wait(true);
    info("");
    try {
      const result = await readConnection(account, { action: "list" });
      if (!mount.current) return;
      const available = previewRows(result.connections, data).filter(
        (r) => r.canOpen,
      );
      set(available);
      if (!available.length)
        info("No connected libraries are sharing book lists.");
    } catch {
      if (mount.current) info("Unable to confirm shared lists. Try again.");
    } finally {
      if (mount.current) wait(false);
    }
  }
  return (
    <>
      <Button disabled={loading} onPress={load}>
        {loading ? "Checking access…" : "Connected Library Sliders"}
      </Button>
      {!!message && <Label>{message}</Label>}
      {rows?.map((r) => (
        <View key={r.id}>
          <Label bold>{r.libraryName}</Label>
          {Object.entries(homeRowLabels)
            .filter(
              ([kind]) =>
                r.collections?.includes(sharedRowScope(kind)) &&
                sharedRowScope(kind),
            )
            .map(([kind, title]) => {
              const matches = (x) => x.source === r.id && x.kind === kind;
              return (
                <Toggle
                  key={kind}
                  title={title}
                  on={sliders.some(matches)}
                  set={(v) =>
                    change(
                      v
                        ? [
                            ...sliders.filter((x) => !matches(x)),
                            { source: r.id, kind },
                          ]
                        : sliders.filter((x) => !matches(x)),
                    )
                  }
                />
              );
            })}
        </View>
      ))}
    </>
  );
}
