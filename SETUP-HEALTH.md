# Apple Watch -> dashboard (automatic sync)

The Watch syncs to Apple Health on your iPhone. A Shortcut reads Health and sends it to your server.
Endpoint: POST https://hopefully-this-works-production.up.railway.app/api/health  (header x-pin = your PIN)

The server accepts ANY subset of these fields, so build the Shortcut in small steps and add fields one at a time:
steps, activeKcal, exerciseMin, restingHR, avgHR, lastHR, sleepHours, workoutMin, workoutCount
Optional: date as YYYY-MM-DD (default is today, Pacific). Numbers can be sent as text.

## 1. Build "Health Sync" (start with steps only)
1. Shortcuts -> + -> name it "Health Sync".
2. Find Health Samples: Type = Steps, Start Date is Today.
3. Calculate Statistics: Sum (of the Health Samples).
4. Get Contents of URL: POST, URL above, Header x-pin, Request Body JSON:
   steps (Text) = the Calculated Statistics variable.
5. Run it once. Allow the Health access prompts. Check Stats -> Apple Watch on the dashboard.

## 2. Add more fields, one at a time (each is Find Health Samples -> Calculate Statistics -> a new JSON key)
- activeKcal: Type = Active Energy, Today, Sum
- exerciseMin: Type = Exercise Time (or Apple Exercise Time), Today, Sum
- avgHR: Type = Heart Rate, Today, Average
- lastHR: Type = Heart Rate, sort by Start Date latest first, Limit 1, then Get Details -> Value
- restingHR: Type = Resting Heart Rate, same as lastHR
- sleepHours: Type = Sleep, in the last 24 hours; total time asleep in hours (the Shortcuts sleep options vary, so test this one last)

## 3. Make it automatic
Shortcuts -> Automation -> + -> pick a trigger -> Run Shortcut "Health Sync" -> set Run Immediately (not Ask Before Running).
Good triggers: Time of Day at 8 AM, 12 PM, 4 PM, 8 PM and 11 PM; Wake Up (Sleep); Charger Connected.

Known limit (not verified): Health data is locked while the iPhone is locked, so a run at a moment when the phone is locked may fail or send nothing. Charger and Wake Up triggers usually happen while you are using the phone.

## Privacy
Only the last 90 days are kept, on your Railway volume, behind your PIN.
