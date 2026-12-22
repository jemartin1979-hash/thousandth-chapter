import React,{useState} from "react";
import {Label,Button} from "./ui";

// Static examples only. Do not open a real shared library or create a trial.
const samples=[
 ["Connected Libraries","Example: Your sister has the hardcover on her shared shelf. Request to borrow it."],
 ["Collection Intelligence","Example: You own volumes 1, 2 and 4. Volume 3 is missing."],
 ["Insurance Center","Example: Review missing replacement estimates and export a PDF inventory."]
];
export function PremiumPreview(){
 const [index,show]=useState(-1);
 if(index<0)return <Button tone="soft" onPress={()=>show(0)}>Explore Premium</Button>;
 return <>
  <Label bold>{samples[index][0]}</Label>
  <Label>{samples[index][1]}</Label>
  <Button tone="soft" onPress={()=>show((index+1)%samples.length)}>Next example</Button>
  <Label>All Premium plans include unlimited books and scans, cloud sync and the same features.</Label>
  <Label>Planned US pricing • $3.99 monthly or $39.99 annually. Founding Lifetime is $99.99 for the first 500 paid lifetime memberships, then $149.99 for the life of the app.</Label>
  <Label>No ads. No distractions. Just your books.</Label>
  <Label>This preview does not start a trial or a purchase.</Label>
  <Button onPress={()=>show(-1)}>Maybe Later</Button>
 </>;
}
