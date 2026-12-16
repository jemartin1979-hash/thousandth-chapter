import {File,Paths} from "expo-file-system";
import {shareAsync} from "expo-sharing";
import {toByteArray} from "base64-js";
import {insuranceAttachmentValid} from "./records";

const types={
  "image/jpeg":["jpg","public.jpeg"],
  "image/png":["png","public.png"],
  "application/pdf":["pdf","com.adobe.pdf"],
};

export async function shareRecord(attachment,share=shareAsync,create=name=>new File(Paths.cache,name)){
  if(!insuranceAttachmentValid(attachment))throw Error("This attachment cannot be opened.");
  const [extension,UTI]=types[attachment.mime];
  const stem=attachment.name.replace(/\.[^.]*$/,"").replace(/[^a-zA-Z0-9 _-]/g,"_").trim().slice(0,90);
  const file=create((stem||"record")+"-"+Date.now()+"."+extension);
  const bytes=toByteArray(attachment.data.split(",")[1]);
  file.create();
  try {
    file.write(bytes);
    await share(file.uri,{mimeType:attachment.mime,UTI});
  } finally {
    if(file.exists)file.delete();
  }
}
