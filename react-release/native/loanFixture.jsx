import React from "react";
import { Context, colors } from "./ui";
import { Loans } from "./Connected";
export function LoanFixture({ account, initial, data }) {
  const [route, set] = React.useState(initial);
  const remember = (patch) => set((old) => ({ ...old, ...patch }));
  return (
    <Context.Provider value={{ account, t: colors({}), data, route, remember }}>
      <Loans />
    </Context.Provider>
  );
}
