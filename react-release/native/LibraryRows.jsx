import React from "react";
import { SymbolIcon } from "./Symbols";
import { View, Pressable } from "react-native";
import { useApp, Label, Card, Cover, Badges, row, wrap, fill } from "./ui";
import { SharedActions } from "./SharedActions";
export function Indicators({ index, book, choose, only }) {
  const { t } = useApp();
  if (!index) return null;
  const links = ["book", "author"].filter((kind) => (!only || only === kind) && index.has(book, kind));
  if (!links.length) return null;
  return (
    <View style={wrap}>
      {links.map((kind) => {
        const title = kind === "book" ? "Matching Books" : "Matching Authors";
        return (
          <Pressable
            key={kind}
            accessibilityRole="button"
            accessibilityLabel={
              title + " · " + (kind === "book" ? book.title : book.author)
            }
            style={{ ...row, minWidth: 32, minHeight: 34, justifyContent: "center", gap: 4 }}
            onPress={event => {
              event?.stopPropagation?.();
              choose(book, kind);
            }}
          >
            <SymbolIcon name={kind==="book"?"Book Match":"Author Match"} size={19} color={t.ink}/>
          </Pressable>
        );
      })}
    </View>
  );
}
export function SharedResult({ book, index, choose, expire, onOpen }) {
  return (
    <Card title={book.sourceName}>
      <Pressable accessibilityRole="button" onPress={onOpen} style={row}>
        <Cover book={book} width={72} />
        <View style={fill}>
          <View style={{...row,gap:2}}>
            <Label big style={{flexShrink:1}}>{book.title}</Label>
            <Indicators only="book" book={book} index={index} choose={choose} />
          </View>
          <View style={{...row,gap:2}}>
            <Label style={{flexShrink:1}}>{book.author || "Unknown author"}</Label>
            <Indicators only="author" book={book} index={index} choose={choose} />
          </View>
          {!!book.isbn && <Label>{book.isbn}</Label>}
          <Badges book={book} />
        </View>
      </Pressable>
      <SharedActions book={book} context={book.context} expire={expire} />
    </Card>
  );
}
