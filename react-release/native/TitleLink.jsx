import React, { useState } from "react";
import { useApp, Body, Card, Field, Button, Label } from "./ui";
import { editionAddress } from "./rules";
import { editionType, updateEdition } from "./edition";

export function TitleLink() {
  const { data, route, limited, save, back, guard, busy } = useApp();
  const [original] = useState(() => data.books.find((b) => b.id === route.id));
  const [value, set] = useState(original?.editionUrl || "");
  if (limited || !editionType(original))
    return <Label>Edition unavailable.</Label>;
  const dirty = value !== (original.editionUrl || "");
  guard.current = dirty ? "dirty" : null;
  const invalid = !!value.trim() && !editionAddress(value);
  return (
    <Body
        actions={(
          <>
            <Button
              tone="save"
              disabled={!dirty || busy || invalid}
              onPress={async () => {
                if (await save((d) => updateEdition(d, original, value)))
                  back(true);
              }}
            >
              Save
            </Button>
            <Button tone="soft" disabled={busy} onPress={() => back()}>
              Cancel
            </Button>
          </>
        )}
      >
      <Card title={original.title}>
        <Field
          title="Paste the HTTPS share link for this edition"
          placeholder="https://"
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={2048}
          value={value}
          set={set}
        />
        <Label>Leave blank to remove the link.</Label>
        {invalid && (
          <Label bold>Use a complete HTTPS link without login details.</Label>
        )}
      </Card>
    </Body>
  );
}
