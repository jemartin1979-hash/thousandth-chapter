import assert from 'node:assert/strict'
import fs from 'node:fs'
const src=fs.readFileSync('port/core.js','utf8')
const {readingUpdate,readingStreak,readingCalendar}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'))
const original={format:'Audiobook',notes:'Keep',rating:4.75,readings:[]}
const first=readingUpdate(original,'2026-12-13','Reading','24','','',72)
assert.equal(first.listeningMinutes,72)
const finished=readingUpdate(first,'2026-12-14','Finished','100','','',300)
assert.equal(finished.rating,4.75)
assert.equal(finished.notes,'Keep')
assert.equal(finished.readings[0].finished,'2026-12-14')
const older=readingUpdate(finished,'2026-12-12','Reading','13','','',39)
assert.equal(older.listeningMinutes,300)
assert.equal(older.status,'Finished')
assert.equal(readingStreak(readingCalendar([older]),'2026-12-14').current,3)
assert.equal(original.readings.length,0)
console.log('Native reading model passed')
