# Hub managers (regional hub logins)

A hub manager signs in on the normal Admin login and sees only their own hub:
co-working requests, seat allocation, halls, hall bookings, members and "Issue agreement".
They do not see visitors, events, feedback, reports, the Hub Managers screen or other hubs.

## Add a hub manager
1. Firebase Console -> Authentication -> Users -> **Add user** (e-mail + password).
2. In the app (full admin) open **Hub Managers**, enter the same e-mail, name and hub, press **Add / update manager**.
3. Share the e-mail and password with that person.

A login that is NOT listed under Hub Managers is a full admin login (as before).
Remove a manager in the same screen, and delete the login in Firebase Console if the person has left.

## Agreements for a hub
- The agreement is the same for every hub (between the company and StartupTN Head Office, Chennai).
- Only the premises address, the building owner and the rent per seat change by hub. Set them in
  `HUB_INFO` in `src/coworkUtils.js`, or type them in the Issue-agreement box each time.
- A hub manager can issue agreements for their own hub only (the Apps Script also checks this).
- After editing Code.gs: Deploy -> Manage deployments -> Edit -> New version.

## Important: where the restriction is enforced
The app screen hides other hubs, and the Apps Script refuses agreements for other hubs.
Database access itself is still controlled by your Firestore rules. While the rules allow any signed-in user
to read/write, a technically skilled hub manager could reach other hubs' data outside the app.
Tighten the rules before relying on this for confidential data (see Firebase Console -> Firestore -> Rules);
also switch off public sign-up: Authentication -> Settings -> User actions -> untick "Enable create (sign-up)".
