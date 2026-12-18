import {userError} from "../port/userError";
import React,{useMemo,useState} from "react";
import {View,Pressable} from "react-native";
import {Field,Label,Button,useApp,row,fill} from "./ui";
import {Popup} from "./Popup";
import {DetailValue} from "./DetailField";
import {addGenres,genreKey,genreOptions,typedGenres,uniqueGenres} from "./genreOptions";

export function GenrePicker({value=[],books=[],change,title="Genre / Categories",disabled=false}){
  const {t}=useApp();
  const [open,setOpen]=useState(false),[staged,setStaged]=useState([]),[query,search]=useState(""),
    [limit,setLimit]=useState(48),[error,report]=useState("");
  const base=useMemo(()=>genreOptions(books,value),[books,value]);
  const options=useMemo(()=>genreOptions([], [...base,...staged]),[base,staged]);
  const selected=new Set(staged.map(genreKey));
  const input=typedGenres(query);
  const filter=genreKey(query);
  const matches=options.filter(g=>!filter||genreKey(g).includes(filter));
  const close=()=>{setOpen(false);search("");report("")};
  function begin(){setStaged(uniqueGenres(value));search("");setLimit(48);report("");setOpen(true)}
  function choose(values){
    try{setStaged(addGenres(staged,values,options));report("");return true}
    catch(e){report(userError(e));return false}
  }
  function toggle(g){
    if(selected.has(genreKey(g))) {
      setStaged(staged.filter(x=>genreKey(x)!==genreKey(g))); report("");
    } else choose([g]);
  }
  function addTyped(){if(input.length&&choose(input)){search("");setLimit(48)}}
  function apply(){
    // Search text alone is not an added genre: only selected rows or Add
    // (including the keyboard submit action) can modify the draft.
    if(JSON.stringify(uniqueGenres(value))!==JSON.stringify(staged))change(staged);
    close();
  }
  return <>
    <View style={{gap:2}}>
      <Label bold style={{fontSize:13,textAlign:"left",alignSelf:"stretch"}}>{title}</Label>
      <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{expanded:open,disabled}}
        accessibilityValue={{text:value.join(", ")||"No genres selected"}} disabled={disabled} onPress={begin}
        style={{...row,minHeight:34,borderRadius:8,borderWidth:1,borderColor:t.border,backgroundColor:t.paper,paddingHorizontal:8,paddingVertical:5}}>
        <DetailValue wide value={value.join(", ")||"Select genres"} fontSize={14} grow/>
        <Label bold style={{fontSize:17}}>⌄</Label>
      </Pressable>
    </View>
    {open&&<Popup title="Select Genres" close={close} top keyboard actions={<>
      <Button small tone="plain" onPress={()=>{setStaged([]);report("")}}>Clear All</Button>
      <View style={fill}/>
      <Button small tone="soft" onPress={close}>Cancel</Button>
      <Button small tone="save" onPress={apply}>Apply</Button>
    </>}>
      <Field compact title="" accessibilityLabel="Search or enter genres" placeholder="Search or enter genres…" value={query}
        set={text=>{search(text);setLimit(48);report("")}} onSubmitEditing={addTyped} returnKeyType="done" autoCorrect={false}/>
      {!!staged.length&&<View style={{...row,flexWrap:"wrap",gap:4}}>
        {staged.map(g=><Button small compact key={genreKey(g)} tone="soft" accessibilityLabel={"Remove "+g} onPress={()=>toggle(g)}>{g+" ×"}</Button>)}
      </View>}
      {!!input.length&&input.some(g=>!selected.has(genreKey(g)))&&
        <Button small tone="soft" accessibilityLabel="Add typed genres" onPress={addTyped}>
          {input.length>1?"+ Add "+input.length+" Genres":("+ Add "+input[0])}
        </Button>}
      {!!error&&<Label color={t.negative} style={{fontSize:12}}>{error}</Label>}
      {matches.slice(0,limit).map(g=>{
        const checked=selected.has(genreKey(g));
        return <Pressable key={genreKey(g)} accessibilityRole="checkbox" accessibilityState={{checked}} accessibilityLabel={g} onPress={()=>toggle(g)}
          style={{...row,minHeight:34,paddingHorizontal:7,paddingVertical:4,borderRadius:5,borderBottomWidth:1,borderColor:t.line,backgroundColor:checked?t.action:"transparent"}}>
          <Label bold={checked} style={{...fill,fontSize:14}}>{g}</Label>
          <View style={{width:18,height:18,borderRadius:4,borderWidth:1,borderColor:checked?t.accentInk:t.border,
            backgroundColor:checked?t.accentInk:"transparent",alignItems:"center",justifyContent:"center"}}>
            {checked&&<Label color={t.paper} bold style={{fontSize:12,lineHeight:14}}>✓</Label>}
          </View>
        </Pressable>
      })}
      {matches.length>limit&&<Button small tone="soft" onPress={()=>setLimit(limit+48)}>Show More</Button>}
      {!matches.length&&<Label style={{fontSize:12}}>No matching genres. Add your own above.</Label>}
    </Popup>}
  </>;
}
