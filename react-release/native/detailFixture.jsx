import React from "react";
import { Context, colors, BookRow } from "./ui";
import { Details } from "./Books";
import { TitleLink } from "./TitleLink";
export function DetailFixture({ data, visit, limited = false, list = false }) {
  const [route, set] = React.useState({ id: "a" });
  const guard = React.useRef(null);
  function open(name, params) {
    visit(name, params);
    if (name === "Title Link") set({ name, ...params });
  }
  return (
    <Context.Provider
      value={{
        data,
        limited,
        t: colors(data.settings),
        route,
        guard,
        open,
        save: async (edit) => {
          edit(data);
          return true;
        },
        back: () => set({ id: "a" }),
      }}
    >
      {list ? (
        <BookRow book={data.books[0]} showLink={!limited} />
      ) : route.name === "Title Link" ? (
        <TitleLink />
      ) : (
        <Details />
      )}
    </Context.Provider>
  );
}
