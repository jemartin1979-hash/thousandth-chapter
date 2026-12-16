import React from "react";
import { View, ScrollView, Text } from "react-native";
import { Button, Label, Cover, Badges, row, fill, useApp } from "./ui";
export function Thoughts({ book, close }) {
  const { t } = useApp();
  return (
    <View
      accessibilityViewIsModal
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "#0006",
        padding: 12,
        justifyContent: "center",
      }}
    >
      <View
        style={{
          maxHeight: "100%",
          backgroundColor: t.card,
          padding: 14,
          borderRadius: 18,
          gap: 10,
        }}
      >
        <View style={row}>
          <Label big style={fill}>
            Thoughts And Feelings
          </Label>
          <Button onPress={close}>Close</Button>
        </View>
        <ScrollView contentContainerStyle={{ gap: 14 }}>
          <View style={row}>
            <Cover book={book} width={84} />
            <View style={fill}>
              <Label big>{book.title}</Label>
              <Label>{book.author || "Unknown author"}</Label>
              <Badges book={book} />
            </View>
          </View>
          <Text
            selectable
            style={{
              fontSize: 17,
              lineHeight: 25,
              color: t.ink,
              borderLeftWidth: 3,
              borderLeftColor: t.gold,
              paddingLeft: 12,
            }}
          >
            {String(book.notes)}
          </Text>
        </ScrollView>
      </View>
    </View>
  );
}
