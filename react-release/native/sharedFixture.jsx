import React from "react";
import { Context, colors } from "./ui";
import { SharedActions } from "./SharedActions";
export function SharedFixture({ account, book, context, data, expire }) {
  const [, refresh] = React.useReducer((n) => n + 1, 0);
  return (
    <Context.Provider
      value={{
        account,
        t: colors({}),
        data,
        save: (edit) => {
          edit(data);
          refresh();
        },
      }}
    >
      <SharedActions book={book} context={context} expire={expire} />
    </Context.Provider>
  );
}
