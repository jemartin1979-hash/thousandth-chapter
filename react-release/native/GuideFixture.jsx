// Documentation-only entry. Never used by the distributed application.
import React from "react";
import { registerRootComponent } from "expo";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useFonts } from "expo-font";
import { Reader } from "./App";
import { today } from "./model";

const day=today(),y=Number(day.slice(0,4)),sample=(id,title,author,format,extra={})=>({
 id,title,author,format,owned:true,added:day,genre:"Fiction",pages:300,status:"Unread",readings:[],noISBN:true,...extra
});
let data={revision:1,years:{},settings:{
 theme:"Lavender",libraryName:"Sample Personal Library",userProfile:{firstName:"Sample",lastName:"Reader",photo:""},
 onboardingComplete:true,goals:{[y]:24},ownershipGoal:100,milestones:[10,50,100],readingAnswers:{[day]:"skip"},
 trackReadingLog:true,showReadingStreak:true,hideRecommendations:true,homeLayout:[],homeTiles:["physical","read","tbr"],
 homeRows:[{source:"own",kind:"recent"}],homeAnnualChart:true,virtualShelves:["Living Room"],customCollections:[],seriesSets:[]
},books:[
 sample("fiction-1","The Garden Of Stars","Avery Hart","Hardcover",{status:"Reading",currentPage:132,pages:320,genre:"Fantasy"}),
 sample("fiction-2","The Quiet Lighthouse","Morgan Vale","Paperback",{status:"Read",readings:[{started:y+"-01-01",finished:y+"-01-12"}],pages:280,genre:"Mystery"}),
 sample("fiction-3","A Map Of Morning","Riley Finch","Audiobook",{status:"Reading",pages:undefined,durationMinutes:240,listeningMinutes:100,listeningPercent:41,genre:"Adventure"}),
 sample("fiction-4","A House Of Leaves And Light","Sam Winter","Kindle eBook",{owned:false,wishlist:true,genre:"Fiction"}),
 sample("fiction-5","The River's Promise","Jordan Wells","Paperback",{status:"Read",readings:[{started:y+"-02-05",finished:y+"-02-12"}],genre:"Romance"})
]};
const repo={snapshot:()=>structuredClone(data),edit:async(_,fn)=>{fn(data);data.revision++;return structuredClone(data);},
 readingSession:(options,onSaved)=>({...options,books:data.books,save:async(_date,_answer,_book,_updated)=>{onSaved(structuredClone(data));return true;}})};
const account={uid:"documentation-fictional-sample",email:"reader@example.invalid",displayName:"Sample Reader",emailVerified:true,providerData:[{providerId:"password"}],getIdToken:async()=>{throw Error("Documentation fixture cannot access the cloud");}};
function GuideFixture(){
 const [font]=useFonts({GreatVibes:require("@expo-google-fonts/great-vibes/400Regular/GreatVibes_400Regular.ttf")});
 if(!font)return null;
 return <SafeAreaProvider><Reader repo={repo} account={account} plan={{tier:"premium",plan:"lifetime",mobileLibrary:"premium",canChangeBooks:true}} font={font} logout={()=>{}} recheck={()=>{}}/></SafeAreaProvider>;
}
registerRootComponent(GuideFixture);
