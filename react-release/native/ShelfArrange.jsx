import React, { useMemo, useRef, useState, useEffect } from "react";
import { View, FlatList, Text } from "react-native";
import { useApp, fill, row } from "./ui";
import { moveBooks } from "./organize";
export const height = 64;
export function buildRows(list, lookup, unassigned) {
  const rows = [];
  for (const group of [
    ...list,
    { name: "", bookIds: unassigned.map((b) => b.id) },
  ]) {
    const { name, bookIds, capacity } = group;
    rows.push({ name, count: bookIds.length, capacity, key: "s:" + name });
    bookIds.forEach((id, i) =>
      rows.push({
        key: "b:" + id,
        name,
        book: lookup.get(id),
        next: bookIds[i + 1] || "",
      }),
    );
  }
  return rows;
}
export function dropAt(rows, id, y) {
  if (!Number.isFinite(y) || y < 0 || y >= rows.length * height) return null;
  const index = Math.floor(y / height),
    r = rows[index];
  if (r.book?.id === id) return null;
  const after = !!r.book && y - index * height >= height / 2;
  const before = r.name && r.book ? (after ? r.next : r.book.id) : "";
  if (before === id) return null;
  const source = rows.find((x) => x.book?.id === id);
  if (
    !source ||
    (source.name === r.name && (!r.name || source.next === before))
  )
    return null;
  return {
    index,
    name: r.name,
    before,
    after,
    full:
      source.name !== r.name &&
      !!rows.find(
        (x) =>
          !x.book && x.name === r.name && x.capacity && x.count >= x.capacity,
      ),
  };
}
export function ShelfArrange({ list, lookup, unassigned }) {
  const { save, limited, busy, t, data } = useApp();
  const rows = useMemo(
    () => buildRows(list, lookup, unassigned),
    [list, lookup, unassigned],
  );
  const ref = useRef(null),
    drag = useRef(null),
    offset = useRef(0),
    size = useRef({ width: 0, height: 0 }),
    timer = useRef(null);
  const [active, set] = useState(null),
    [message, report] = useState("");
  function cancel() {
    clearInterval(timer.current);
    timer.current = null;
    drag.current = null;
    set(null);
  }
  useEffect(
    () => () => {
      clearInterval(timer.current);
      drag.current = null;
    },
    [],
  );
  function preview() {
    const d = drag.current;
    if (!d) return;
    const valid =
      d.x >= 0 &&
      d.x < size.current.width &&
      d.y >= 0 &&
      d.y < size.current.height;
    const target = valid ? dropAt(rows, d.id, offset.current + d.y) : null;
    d.target = target;
    set({ id: d.id, title: d.title, target, y: d.y });
  }
  function start(e, index, book) {
    if (busy || drag.current || !book || !size.current.width) return;
    const { pageX, pageY, locationX, locationY } = e.nativeEvent;
    const x = Number.isFinite(locationX) ? locationX : 22;
    const y =
      index * height +
      (Number.isFinite(locationY) ? locationY : 32) -
      offset.current;
    drag.current = {
      id: book.id,
      title: book.title,
      revision: data.revision,
      dx: x - pageX,
      dy: y - pageY,
      x,
      y,
      startY: y,
    };
    report("");
    preview();
    timer.current = setInterval(() => {
      const d = drag.current;
      if (
        !d ||
        Math.abs(d.y - d.startY) < 6 ||
        d.x < 0 ||
        d.x >= size.current.width ||
        d.y < 0 ||
        d.y >= size.current.height
      )
        return;
      const step = d.y < 36 ? -10 : d.y > size.current.height - 36 ? 10 : 0;
      if (step) {
        const next = Math.max(
          0,
          Math.min(
            rows.length * height - size.current.height,
            offset.current + step,
          ),
        );
        if (next !== offset.current)
          ref.current?.scrollToOffset({ offset: next, animated: false });
      }
    }, 32);
  }
  function move(e) {
    const d = drag.current;
    if (!d) return;
    const n = e.nativeEvent;
    if (n.touches?.length > 1) {
      cancel();
      return;
    }
    d.x = n.pageX + d.dx;
    d.y = n.pageY + d.dy;
    preview();
  }
  async function finish(e) {
    if (e.nativeEvent.touches?.length) {
      cancel();
      return;
    }
    move(e);
    const d = drag.current;
    if (!d) return;
    cancel();
    if (
      !d.target ||
      Math.abs(d.y - d.startY) < 6 ||
      d.revision !== data.revision
    )
      return;
    const { name, before, full } = d.target;
    if (full) {
      report("Shelf full. No books moved.");
      return;
    }
    const ok = await save((draft) =>
      moveBooks(draft, [d.id], name, limited, before, true),
    );
    if (ok) report(d.title + " moved to " + (name || "Unassigned"));
  }
  const target = active?.target;
  const hint = target
    ? target.full
      ? "Shelf full"
      : (target.name || "Unassigned") +
        (target.before
          ? " · Before " + lookup.get(target.before)?.title
          : " · End")
    : "Release outside a destination to cancel";
  return (
    <View style={{ ...fill, paddingHorizontal: 10 }}>
      <View style={{ height: 66, justifyContent: "center" }}>
        <Text
          numberOfLines={2}
          accessibilityLiveRegion="polite"
          style={{
            color: target?.full ? t.negative : t.ink,
            fontWeight: "600",
          }}
        >
          {active
            ? active.title + " → " + hint
            : message ||
              "Drag a book by its handle. Drop on a shelf name to move it to the end."}
        </Text>
      </View>
      <View
        testID="arrange-list"
        style={{ ...fill, overflow: "hidden" }}
        onLayout={(e) => {
          size.current = e.nativeEvent.layout;
          if (drag.current) cancel();
        }}
        onTouchMove={move}
        onTouchEnd={finish}
        onTouchCancel={cancel}
      >
        <FlatList
          ref={ref}
          data={rows}
          extraData={active}
          keyExtractor={(r) => r.key}
          scrollEnabled={!active}
          scrollEventThrottle={16}
          onScroll={(e) => {
            offset.current = e.nativeEvent.contentOffset.y;
            if (drag.current) preview();
          }}
          getItemLayout={(_, index) => ({
            index,
            length: height,
            offset: index * height,
          })}
          renderItem={({ item: r, index }) => {
            const hit = index === target?.index;
            const line = target?.full ? t.negative : t.gold;
            return (
              <View
                style={{
                  ...row,
                  height,
                  backgroundColor: r.book ? t.card : t.green,
                  opacity: active && r.book?.id === active.id ? 0.45 : 1,
                }}
              >
                {r.book ? (
                  <>
                    <View
                      accessibilityLabel={"Drag " + r.book.title}
                      testID={"drag-" + r.book.id}
                      onTouchStart={(e) => start(e, index, r.book)}
                      style={{
                        width: 48,
                        height,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: t.line,
                      }}
                    >
                      <Text
                        pointerEvents="none"
                        style={{ color: t.ink, fontSize: 26 }}
                      >
                        ≡
                      </Text>
                    </View>
                    <View pointerEvents="none" style={fill}>
                      <Text
                        numberOfLines={1}
                        style={{ color: t.ink, fontWeight: "bold" }}
                      >
                        {r.book.title}
                      </Text>
                      <Text numberOfLines={1} style={{ color: t.ink }}>
                        {[r.book.author, r.book.format, r.book.isbn]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </View>
                  </>
                ) : (
                  <Text
                    numberOfLines={2}
                    style={{
                      ...fill,
                      color: t.headerInk,
                      fontWeight: "bold",
                      padding: 10,
                    }}
                  >
                    {r.name || "Unassigned"} · {r.count}
                    {r.capacity ? " / " + r.capacity : ""}
                  </Text>
                )}
                {hit && (
                  <View
                    pointerEvents="none"
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      height: 4,
                      backgroundColor: line,
                      ...(target.after || !r.book ? { bottom: 0 } : { top: 0 }),
                    }}
                  />
                )}
              </View>
            );
          }}
        />
      </View>
    </View>
  );
}
