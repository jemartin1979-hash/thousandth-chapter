import {usePageScroll,pageScrollKey} from "./pageScroll";
import React, { useState, useMemo } from "react";
import { View, FlatList, ScrollView } from "react-native";
import {
  Label,
  Button,
  Field,
  BookRow,
  Toggle,
  Card,
  wrap,
  row,
  fill,
  useApp,
} from "./ui";
import { Select } from "./Books";
import { moveBooks, physical, shelfSearch } from "./organize";
import { shelfSuggestedLocation, shelfLayoutState } from "./shelfRules";
import ISBNScanner from "../port/camera/ISBNScanner";
export function ShelfFinder({ list }) {
  const { data, route, remember, open, save, limited, busy, t, guard, scrollPositions } =
    useApp();
  const pageScroll=usePageScroll(scrollPositions,pageScrollKey(route),{list:true});
  const [scan, scanner] = useState(false);
  const { find = "", chosen = [], destination = "", before = "" } = route;
  const books = useMemo(() => data.books.filter(physical), [data.books]);
  const layouts = useMemo(
    () => shelfLayoutState(data.settings),
    [data.settings],
  );
  const matches = useMemo(
    () => shelfSearch(books, find, limited),
    [books, find, limited],
  );
  const locations = new Set(list.map((g) => g.name));
  const byId = new Map(books.map((b) => [b.id, b]));
  const ids = chosen.filter((id) => byId.has(id));
  const selected = new Set(ids);
  const target = list.find((g) => g.name === destination);
  const positions = (target?.bookIds || [])
    .filter((id) => !selected.has(id))
    .map((id) => ({ id, name: byId.get(id)?.title || "Untitled" }));
  const [message, show] = useState("");
  guard.current = scan ? () => scanner(false) : null;
  if (scan)
    return (
      <ISBNScanner
        accent={t.green}
        onClose={() => scanner(false)}
        onScan={(isbn) => {
          remember({ find: isbn });
          scanner(false);
        }}
      />
    );
  function choose(b, on, suggestion) {
    const next = on ? [...ids, b.id] : ids.filter((x) => x !== b.id);
    remember({
      chosen: next,
      before: "",
      destination:
        next.length === 0
          ? ""
          : ids.length
            ? destination
            : suggestion || (locations.has(b.shelf) ? b.shelf : ""),
    });
    show("");
  }
  async function move() {
    if (await save((d) => moveBooks(d, ids, destination, limited, before))) {
      remember({ chosen: [], destination: "", before: "" });
      show(
        ids.length +
          " " +
          (ids.length === 1 ? "book" : "books") +
          " moved to " +
          (destination || "Unassigned"),
      );
    }
  }
  return (
    <View style={{ ...fill, padding: 10, gap: 8 }}>
      <Label big>Find Books on Shelves</Label>
      <View style={row}>
        <View style={fill}>
          <Field
            title=""
            accessibilityLabel="Shelf Search"
            placeholder={limited ? "Title or author" : "Title, author or ISBN"}
            value={find}
            set={(find) => remember({ find })}
          />
        </View>
        {!!find && (
          <Button small tone="soft" onPress={() => remember({ find: "" })}>
            Clear
          </Button>
        )}
        {!limited && (
          <Button small onPress={() => scanner(true)}>
            Scan ISBN
          </Button>
        )}
      </View>
      {!!message && <Label>{message}</Label>}
      {!!ids.length && (
        <View style={{ maxHeight: "50%" }}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Select
              title="Move To"
              all="Unassigned"
              value={destination}
              options={list}
              set={(destination) => remember({ destination, before: "" })}
            />
            {!limited && !!positions.length && (
              <Select
                title="Place Before"
                all="End of Shelf"
                value={before}
                options={positions}
                set={(before) => remember({ before })}
              />
            )}
          </ScrollView>
          <View style={wrap}>
            <Button
              tone="save"
              disabled={busy || (!!destination && !target)}
              onPress={move}
            >
              {"Move " +
                ids.length +
                " Selected " +
                (ids.length === 1 ? "Book" : "Books")}
            </Button>
            <Button
              tone="soft"
              disabled={busy}
              onPress={() =>
                remember({ chosen: [], destination: "", before: "" })
              }
            >
              Clear Selection
            </Button>
          </View>
        </View>
      )}
      <FlatList {...pageScroll.props}
        key={find}
        data={matches}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(b) => b.id}
        ListEmptyComponent={<Label>No Matching Owned Physical Books</Label>}
        renderItem={({ item: b }) => {
          const name = locations.has(b.shelf) ? b.shelf : "";
          const layout = layouts.find((l) => l.name === name);
          const pos = layout?.ordered ? layout.order.indexOf(b.id) : -1;
          const suggestion =
            !limited && find.trim() ? shelfSuggestedLocation(b, books) : "";
          return (
            <Card>
              <BookRow small book={b} />
              <Label>
                {(name || "Unassigned") +
                  (pos >= 0 ? " · Position " + (pos + 1) : "") +
                  (suggestion ? " · Suggested Shelf: " + suggestion : "")}
              </Label>
              <View style={wrap}>
                {(!limited || !ids.length || selected.has(b.id)) && (
                  <Toggle
                    title={"Select " + b.title}
                    on={selected.has(b.id)}
                    set={(on) => choose(b, on, suggestion)}
                  />
                )}
                <Button
                  small
                  tone="soft"
                  onPress={() => open("Book Details", { id: b.id })}
                >
                  View
                </Button>
              </View>
            </Card>
          );
        }}
      />
    </View>
  );
}
