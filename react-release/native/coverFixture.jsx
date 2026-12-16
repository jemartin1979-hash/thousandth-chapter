import React from "react";
import {Context, colors} from "./ui";
import {CoverLookup} from "./Photos";

export function CoverFixture({book,set,automatic=false}){
  const attempted=React.useRef(false);
  return <Context.Provider value={{t:colors({}),data:{settings:{}}}}>
    <CoverLookup book={book} set={set} seed={book} automatic={automatic} attempted={attempted}/>
  </Context.Provider>;
}
