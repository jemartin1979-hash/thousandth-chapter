import {userError} from "../port/userError";
import {ISBNField} from "./ISBNLine";
import React, { useState } from "react";
import { View } from "react-native";
import { Body, Card, Label, Button, Field, BookRow, Choices, wrap } from "./ui";
import { copyFormats, candidates, stageCopy } from "./checklist";
import ISBNScanner from "../port/camera/ISBNScanner";
export function Member({
  member,
  books,
  members,
  accept,
  cancel,
  remove,
  original,
  scanning,
  scan,
}) {
  const [m, set] = useState(member),
    [error, fail] = useState(""),
    [format, choose] = useState("Hardcover"),
    [confirm, ask] = useState("");
  const b = books.find((x) => x.id === m.bookId);
  const options = m.title?.trim()
    ? candidates(
        m,
        books,
        members.filter((x) => x !== member),
      )
    : [];
  function change(key, value) {
    set({ ...m, [key]: value, bookId: undefined });
    ask("");
    fail("");
  }
  function stage(kind) {
    try {
      if (!b && options.length)
        throw Error("Choose the matching library copy first.");
      const book = stageCopy(m, b, kind, format);
      accept({ ...m, bookId: book.id }, book);
    } catch (e) {
      ask("");
      fail(userError(e));
    }
  }
  if (scanning)
    return (
      <ISBNScanner
        onClose={() => scan(false)}
        onScan={(isbn) => {
          change("isbn", isbn);
          scan(false);
        }}
      />
    );
  return (
    <Body
      actions={
        confirm === "owned" ? (
          <>
            <Button tone="save" onPress={() => stage("owned")}>
              Confirm Owned Copy
            </Button>
            <Button tone="soft" onPress={() => ask("")}>
              Cancel
            </Button>
          </>
        ) : confirm === "remove" ? (
          <>
            <Button tone="danger" onPress={remove}>
              Confirm Removal
            </Button>
            <Button onPress={() => ask("")}>Cancel</Button>
          </>
        ) : (
          <>
            <Button
              disabled={!m.title?.trim()}
              tone="save"
              onPress={() => accept(m)}
            >
              Apply
            </Button>
            <Button tone="soft" onPress={cancel}>
              Cancel
            </Button>
            {original && (
              <Button tone="danger" onPress={() => ask("remove")}>
                Remove Member
              </Button>
            )}
          </>
        )
      }
    >
      <Card title="Checklist Member">
        <Field
          title="Member Title"
          value={m.title}
          set={(v) => change("title", v)}
        />
        <Field
          title="Member Author"
          value={m.author}
          set={(v) => change("author", v)}
        />
        <ISBNField
          title="Individual ISBN"
          value={m.isbn}
          set={(v) => change("isbn", v)}
        />
        <Button onPress={() => scan(true)}>Scan ISBN</Button>
        {b ? (
          <>
            <Label bold>
              {b.owned ? "Owned" : b.wishlist ? "Wishlist" : "Linked"} ·{" "}
              {b.title}
            </Label>
            <Button tone="soft" onPress={() => change("title", m.title)}>
              Unlink Copy
            </Button>
          </>
        ) : (
          <>
            <Label>
              {options.length
                ? "Choose a matching copy"
                : "No linked library book"}
            </Label>
            {options.map((x) => (
              <View key={x.id}>
                <BookRow
                  small
                  book={x}
                  action={() => {
                    set({ ...m, bookId: x.id });
                    fail("");
                  }}
                />
                <Label>
                  {[x.format, x.edition, x.shelf, x.isbn]
                    .filter(Boolean)
                    .join(" · ")}
                </Label>
              </View>
            ))}
          </>
        )}
        {!!error && <Label>{error}</Label>}
        {confirm === "owned" ? (
          <>
            <Choices options={copyFormats} value={format} set={choose} />
          </>
        ) : confirm === "remove" ? (
          <>
            <Label>
              Remove this member from the checklist? The library book will stay
              in your library.
            </Label>
          </>
        ) : (
          <>
            {!b?.owned && (
              <View style={wrap}>
                <Button
                  disabled={!m.title?.trim()}
                  onPress={() => {
                    choose(
                      copyFormats.includes(b?.format) ? b.format : "Hardcover",
                    );
                    ask("owned");
                  }}
                >
                  Mark Owned
                </Button>
                {!b?.wishlist && (
                  <Button
                    disabled={!m.title?.trim()}
                    onPress={() => stage("wishlist")}
                  >
                    Add to Wishlist
                  </Button>
                )}
              </View>
            )}
            <Label>Changes take effect when you save the checklist.</Label>
          </>
        )}
      </Card>
    </Body>
  );
}
