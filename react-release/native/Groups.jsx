import {usePageScroll,pageScrollKey} from "./pageScroll";
import {ShelfBody,ShelfItem} from "./ShelfDrag";
import { ShelfArrange } from "./ShelfArrange";
import ISBNScanner from "../port/camera/ISBNScanner";
import { shelfSearch } from "./organize";
import { ShelfFinder } from "./ShelfFinder";
import React, { useState, useMemo } from "react";
import { View, FlatList, Text, Pressable } from "react-native";
import {
  useApp,
  Cover,
  BookRow,
  Label,
  Button,
  Field,
  Toggle,
  Card,
  Body,
  row,
  wrap,
  fill,
} from "./ui";
import { groups, changeGroup, physical } from "./organize";
import { shelfSuggestedLocation, spineStyle } from "./shelfRules";
function ShelfRow({ books, view }) {
  const { open } = useApp();
  if (!books.length) return null;
  return (
    <FlatList
      horizontal
      data={books}
      keyExtractor={(b) => b.id}
      contentContainerStyle={{
        alignItems: "flex-end",
        gap: 4,
        paddingBottom: 4,
        borderBottomWidth: 5,
        borderColor: "#886044",
      }}
      renderItem={({ item: b }) => {
        if (view === "list")
          return (
            <View style={{ width: 235 }}>
              <BookRow small book={b} />
            </View>
          );
        const style = spineStyle(b);
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={[b.title, b.author].filter(Boolean).join(", ")}
            onPress={() => open("Book Details", { id: b.id })}
          >
            {view === "covers" ? (
              <Cover book={b} width={69} />
            ) : (
              <View
                style={{
                  ...style,
                  borderRadius: 4,
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <View
                  style={{
                    width: style.height - 10,
                    transform: [{ rotate: "-90deg" }],
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{ fontSize: 12, fontWeight: "700", color: "white" }}
                  >
                    {b.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ fontSize: 10, color: "white" }}
                  >
                    {b.author}
                  </Text>
                </View>
              </View>
            )}
          </Pressable>
        );
      }}
    />
  );
}
export function Groups() {
  const { data, route, save, limited, busy, open } = useApp();
  const { kind, task, id } = route,
    collections = kind === "collections";
  const list = useMemo(
    () => groups(data, kind, limited),
    [data, kind, limited],
  );
  const [name, type] = useState("");
  const view = data.settings.virtualShelfView || "spines";
  const lookup = useMemo(
    () => new Map(data.books.map((b) => [b.id, b])),
    [data.books],
  );
  const unassigned = collections
    ? []
    : data.books.filter(
        (b) => physical(b) && !list.some((g) => g.name === b.shelf),
      );
  if (task === "arrange")
    return <ShelfArrange list={list} lookup={lookup} unassigned={unassigned} />;
  if (task === "find") return <ShelfFinder list={list} />;
  if (task) return <GroupEdit group={list.find((x) => x.id === id)} />;
  const Host=collections?Body:ShelfBody, Item=collections?Card:ShelfItem;
  return (
    <Host>
      <Card title={collections ? "Custom Collections" : "Virtual Bookshelf"}>
        {route.showBoth && (
          <View style={wrap}>
            <Button
              tone="soft"
              onPress={() =>
                open("Organization", {
                  kind: collections ? "shelves" : "collections",
                })
              }
            >
              {collections ? "Virtual Bookshelf" : "Custom Collections"}
            </Button>
          </View>
        )}
        {!collections && list.length > 0 && (
          <Button
            tone="soft"
            onPress={() => open("Organization", { kind, task: "arrange" })}
          >
            Arrange Shelves
          </Button>
        )}
        {!collections && (
          <Button onPress={() => open("Organization", { kind, task: "find" })}>
            Find and Move Books
          </Button>
        )}
        {!collections && (
          <View style={wrap}>
            {[
              ["spines", "Spines"],
              ["covers", "Book Covers"],
              ["list", "List"],
            ].map(([key, title]) => (
              <Button
                key={key}
                small
                disabled={busy}
                tone={view === key ? undefined : "soft"}
                onPress={() =>
                  save((d) => {
                    d.settings.virtualShelfView = key;
                  })
                }
              >
                {title}
              </Button>
            ))}
          </View>
        )}
        {limited && list.length ? (
          <Label>
            Free includes one {collections ? "collection" : "bookshelf"}.
          </Label>
        ) : (
          <>
            <Field
              title={collections ? "Collection Name" : "Shelf Name"}
              value={name}
              maxLength={100}
              set={type}
            />
            <Button
              disabled={busy || !name.trim()}
              onPress={async () => {
                if (
                  await save((d) =>
                    changeGroup(d, kind, null, { name }, limited),
                  )
                )
                  type("");
              }}
            >
              Add
            </Button>
          </>
        )}
      </Card>
      {!!unassigned.length && (
        <Card title={"Unassigned · " + unassigned.length}>
          <ShelfRow books={unassigned} view={view} />
        </Card>
      )}
      {list.map((g) => {
        const edit = (task) => open("Organization", { kind, id: g.id, task });
        return (
          <Item key={g.id} title={g.name} name={g.name}>
            {!collections && (
              <ShelfRow
                books={g.bookIds.map((id) => lookup.get(id)).filter(Boolean)}
                view={view}
              />
            )}
            <Label>
              {g.bookIds.length} Books
              {g.capacity ? " · Capacity " + g.capacity : ""}
            </Label>
            <View style={wrap}>
              <Button
                small
                onPress={() =>
                  open("Library", {
                    filters: collections
                      ? { collection: g.id }
                      : { shelf: g.name },
                  })
                }
              >
                View Books
              </Button>
              <Button small onPress={() => edit("books")}>
                {collections ? "Manage Books" : "Assign Books"}
              </Button>
              <Button small tone="soft" onPress={() => edit("rename")}>
                {collections ? "Rename" : "Edit Shelf"}
              </Button>
              <Button
                small
                tone="danger"
                disabled={!collections && !!g.bookIds.length}
                onPress={() => edit("remove")}
              >
                Remove
              </Button>
            </View>
          </Item>
        );
      })}
    </Host>
  );
}
function GroupEdit({ group }) {
  const { data, route, save, limited, busy, back, guard, scrollPositions } = useApp();
  const pageScroll=usePageScroll(scrollPositions,pageScrollKey(route),{list:true});
  const { kind, id, task } = route,
    collection = kind === "collections";
  const [name, type] = useState(group?.name || ""),
    [capacity, cap] = useState(String(group?.capacity || "")),
    [ids, set] = useState(group?.bookIds || []),
    [query, search] = useState(""),
    [scanning, scan] = useState(false);
  const source = useMemo(
    () => (collection ? data.books : data.books.filter(physical)),
    [data, collection],
  );
  if (!group) return <Label>Group unavailable</Label>;
  const selected = new Set(ids);
  const dirty =
    name !== group.name ||
    capacity !== String(group.capacity || "") ||
    ids !== group.bookIds;
  guard.current = scanning ? () => scan(false) : dirty ? "dirty" : null;
  if (scanning)
    return (
      <ISBNScanner
        onClose={() => scan(false)}
        onScan={(isbn) => {
          search(isbn);
          scan(false);
        }}
      />
    );
  async function apply(edit) {
    if (await save((d) => changeGroup(d, kind, id, edit, limited))) back(true);
  }
  if (task === "remove")
    return (
      <Body
        actions={(
          <>
            <Button
              disabled={busy}
              tone="danger"
              onPress={() => apply({ remove: true })}
            >
              Confirm Removal
            </Button>
            <Button onPress={() => back()}>Cancel</Button>
          </>
        )}
      >
        <Card title={group.name}>
          <Label>
            {collection
              ? "Remove this collection? Your books will not be deleted."
              : "Remove this empty shelf?"}
          </Label>
        </Card>
      </Body>
    );
  if (task === "rename")
    return (
      <Body
        actions={(
          <>
            <Button
              disabled={!dirty || busy || !name.trim()}
              tone="save"
              onPress={() => apply({ name, capacity })}
            >
              Save
            </Button>
          </>
        )}
      >
        <Card title={collection ? "Rename Collection" : "Edit Shelf"}>
          <Field
            title={collection ? "Collection Name" : "Shelf Name"}
            value={name}
            maxLength={100}
            set={type}
          />
          {!collection && !limited && (
            <Field
              title="Capacity (0 for unlimited)"
              value={capacity}
              set={cap}
              keyboardType="number-pad"
            />
          )}
        </Card>
      </Body>
    );
  const q = query.trim().toLowerCase();
  const filtered = shelfSearch(source, q, limited, collection);
  function move(index, delta) {
    const next = ids.slice();
    next.splice(index + delta, 0, ...next.splice(index, 1));
    set(next);
  }
  const lookup = new Map(source.map((b) => [b.id, b]));
  const rows =
    !collection && !q
      ? [
          ...ids.map((x) => lookup.get(x)).filter(Boolean),
          ...filtered.filter((b) => !selected.has(b.id)),
        ]
      : filtered;
  return (
    <View style={{ ...fill, padding: 10, gap: 6 }}>
      <Label big>{group.name}</Label>
      <View style={row}>
        <Label style={fill}>
          {ids.length} selected{group.capacity ? " / " + group.capacity : ""}
        </Label>
        <Button
          disabled={!dirty || busy}
          tone="save"
          onPress={() => apply({ ids, ordered: !collection })}
        >
          Save
        </Button>
      </View>
      <View style={row}>
        <View style={fill}>
          <Field
            title=""
            accessibilityLabel="Find Books"
            placeholder={limited ? "Title or author" : "Title, author or ISBN"}
            value={query}
            set={search}
          />
        </View>
        {!limited && (
          <Button small onPress={() => scan(true)}>
            Scan ISBN
          </Button>
        )}
      </View>
      <FlatList {...pageScroll.props}
        data={rows}
        keyExtractor={(b) => b.id}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item: b }) => {
          const index = ids.indexOf(b.id);
          return (
            <View style={{ paddingVertical: 7 }}>
              <Toggle
                title={[b.title, b.author, b.format, b.isbn]
                  .filter(Boolean)
                  .join(" · ")}
                on={selected.has(b.id)}
                set={(on) =>
                  set(on ? [...ids, b.id] : ids.filter((x) => x !== b.id))
                }
              />
              {!collection && (
                <Label>
                  {b.shelf ||
                    (!limited &&
                    shelfSuggestedLocation(b, source) === group.name
                      ? "Suggested for this shelf"
                      : "Unassigned")}
                </Label>
              )}
              {!collection && !limited && index >= 0 && !q && (
                <View style={row}>
                  <Label>Position {index + 1}</Label>
                  <Button
                    small
                    disabled={!index}
                    onPress={() => move(index, -1)}
                  >
                    Up
                  </Button>
                  <Button
                    small
                    disabled={index === ids.length - 1}
                    onPress={() => move(index, 1)}
                  >
                    Down
                  </Button>
                </View>
              )}
            </View>
          );
        }}
      />
    </View>
  );
}
