import {Image} from "react-native";
import {policy} from "./providerPolicy";
import {createCoverService} from "./openLibraryCovers";

// Native and web load the provider URL directly; no server proxy, binary
// rehosting, crop/rectification or paid service.
const probe=url=>new Promise((resolve,reject)=>{
  const result=Image.getSize(url,(width,height)=>resolve({width,height}),reject);
  if(result?.then)result.then(resolve,reject);
});
async function fetchEdition(isbn,signal){
  const response=await fetch("https://openlibrary.org/isbn/"+isbn+".json",{
    signal,credentials:"omit",headers:{Accept:"application/json"}
  });
  if(!response.ok)throw Error("Cover choices unavailable");
  // The documented ISBN route can redirect to an edition record.
  if(response.url){
    const u=new URL(response.url);
    if(u.origin!=="https://openlibrary.org"||
      !/^\/(?:books\/OL\d+M|isbn\/97[89]\d{10})\.json$/.test(u.pathname))
      throw Error("Unexpected provider response");
  }
  const body=await response.text();
  if(body.length>250000)throw Error("Cover record too large");
  return JSON.parse(body);
}
export const openLibraryCovers=createCoverService({readPolicy:policy,probe,fetchEdition});
