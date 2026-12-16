import React from "react";
import { Context, colors } from "./ui";
import { Enrollment as Entry } from "./Enrollment";
export { enrollmentStatus, passwordHint } from "./Enrollment";
export function Enrollment(props) {
  return (
    <Context.Provider value={{ t: colors() }}>
      <Entry {...props} />
    </Context.Provider>
  );
}
