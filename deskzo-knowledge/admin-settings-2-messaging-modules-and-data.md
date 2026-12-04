# Settings Tour, Part 2: Customers, Leads, Lists, Module Settings and Data — Deskzo

This part of the Deskzo Settings tour covers the groups Customers & messaging, Leads, Lists & taxonomy, the Module settings section, and Data & continuity. Settings is part of every Deskzo product; a screen for a module only shows when that module is in your plan and switched on.

## Q: What is in the Customers & messaging group of Settings?
A: This group has:
- **Customer portal** — who gets a portal login and what they see (needs **Manage the customer portal**).
- **Mail & messaging** — the providers that send marketing mail and when mail may go out.
- **Customer emails** — every email customers get, with switches for the automatic ones.
- **Email notifications** — which notifications are also emailed, for everyone.
- **Customer feedback** — how long a feedback link lasts and what it says.
- **Support email** — the address forwarded in so every email becomes a ticket.
- **Customer inbox** — website chat and WhatsApp numbers.
- **Renewals** — what happens when a subscription is not renewed.
- **Cloud calling** — connect your cloud telephony so Call buttons ring through your business number.
Except Customer portal, these need the **Change organisation settings** permission.

## Q: How do I stop an automatic email that goes to customers?
A: Go to Settings → Customer emails. The screen lists every email your customers get from Deskzo, where it is sent from, and what stops it. The automatic ones have a switch. Turn off the one you do not want. You need the **Change organisation settings** permission.

## Q: How do I choose which notifications are emailed to staff?
A: Go to Settings → Email notifications. Choose which notifications are emailed as well as shown in the app. The choice is the same for everyone. Each person can still choose their own notices in Settings → Notification preferences. You need the **Change organisation settings** permission and the Notifications module.

## Q: What is in the Leads group of Settings?
A: The Leads group has:
- **Pipeline** — the stages a lead moves through: names, order and colours (needs **Manage the sales pipeline**).
- **Lead assignment** — who a new lead goes to: round robin, fewest open leads, or by brand, designation, source or state.
- **Lead capture API** — keys for your websites to send enquiries in as leads.
- **IndiaMART** — connect your IndiaMART Lead Manager so every buyer enquiry comes into Leads on its own (India only).
- **JustDial** — connect your JustDial listing so every enquiry on it comes into Leads the moment it's made (India only).
- **Developers & API** — keys for the public API, for Zapier, Make or your own systems.
The Leads guide covers the pipeline and lead assignment in detail.

## Q: How do I bring IndiaMART enquiries into Deskzo?
A: 1. In IndiaMART's seller panel, open Lead Manager → Import/Export Leads → Pull API, and generate the CRM key. IndiaMART emails it to your primary address. The Pull API is part of IndiaMART's paid plans.
2. In Deskzo, go to Settings → IndiaMART, paste the key, and click **Connect**. Deskzo checks it with IndiaMART and brings in the last day's enquiries straight away.
3. Choose who enquiries go to: the lead assignment rules, as a website's enquiries do, or one person.
After that, Deskzo reads IndiaMART every ten minutes. Each enquiry becomes a lead marked with the source **IndiaMART**: direct enquiries, buy-leads, calls and WhatsApp enquiries. Each lead gets the buyer's company, contact, product and message, and it is matched, assigned and scored as a website enquiry is. **Read now** reads at once; IndiaMART allows one read every five minutes. You need the **Change organisation settings** permission.

## Q: How do I get IndiaMART enquiries the moment they arrive?
A: Connect IndiaMART first. Then copy the push address from Settings → IndiaMART. In IndiaMART's Lead Manager, open Import/Export Leads → Push API, choose **Other**, and paste it as the Webhook Listener URL. IndiaMART confirms it with an OTP to your primary mobile. Each enquiry then arrives at once. An enquiry that comes both ways, pushed and read, still becomes only one lead.

## Q: IndiaMART says "no longer accepts the key". What do I do?
A: IndiaMART expires a key that goes unused for seven days, and the old key when a new one is made. Generate the current key in Lead Manager → Import/Export Leads → Pull API and paste it in Settings → IndiaMART. Deskzo then reads in the enquiries from the time the key wasn't working, so none are missed.

## Q: How do I bring JustDial enquiries into Deskzo?
A: JustDial has no key to paste. It sends each enquiry on your listing to an address you give it.
1. In Deskzo, go to Settings › JustDial and click **Make the address**.
2. Click **Copy an email to JustDial** and send it to your JustDial account manager. The email has the address and asks them to switch on lead delivery for your listing. JustDial's lead delivery is part of its paid listings.
3. Choose who enquiries go to: the lead assignment rules, as a website's enquiries do, or one person.
Once JustDial sets it up, each enquiry comes into Leads the moment it's made, marked with the source **JustDial**. The lead has the person's name and mobile, what they looked for, and where. It is matched, assigned and scored as a website enquiry is. An enquiry JustDial sends twice still becomes only one lead. Settings › JustDial shows when the last one arrived. Opening the address in a browser answers NO LEADID, which shows the address is working. You need the **Change organisation settings** permission.

## Q: Someone else has our JustDial address. What do I do?
A: Anybody with the address can send leads in. Go to Settings › JustDial and click **Make a new address**. The old address stops working at once. Send the new one to your JustDial account manager; no enquiry comes in until they change it.

## Q: How do I connect Knowlarity for cloud calling?
A: Deskzo works with one cloud calling account at a time: CallerDesk or Knowlarity. To move from one to the other, disconnect the first. The calls it already logged stay.
1. In Knowlarity, get the SR API key from your SuperReceptionist account's settings. Get the application access key from Knowlarity's developer portal (developer.knowlarity.com); Knowlarity calls it the x-api-key.
2. In Deskzo, go to Settings → Cloud calling, choose **Knowlarity**, and enter both keys. Pick the plan channel your account is on (most are **Basic**) and the Knowlarity number to call from. Left empty, the account's first number is used. Click **Connect Knowlarity**. Deskzo checks the keys with Knowlarity and registers the number for click-to-call.
3. Under **Whose phone is whose**, enter each person's phone number as it is added as an agent on your Knowlarity account.
After that, Deskzo reads Knowlarity's call log every five minutes, starting with the last 30 days. Calls to people on file are logged on Calls as whoever took them, with the recording. A missed call becomes a callback. People with a number get **Call through Knowlarity** in a call dialog: Knowlarity rings their phone first, then the customer, who sees the business number. You need the **Change organisation settings** permission and the Calls module.

## Q: Knowlarity says "Agent Number not register with SR account". What do I do?
A: Knowlarity only rings phones that are added as agents on its account. Add the person's number as an agent in Knowlarity. Then check that the number in Settings → Cloud calling → **Whose phone is whose** is the same one.

## Q: What is in the Lists & taxonomy group of Settings?
A: This group has:
- **Lists** — industries, company types, contact designations, project types and vault tags.
- **Customer categories** — how customers are grouped, with an icon and colour (needs **Manage customer categories**).
- **Custom fields** — your own fields on companies, contacts, leads, orders and products (needs **Manage custom fields**).
- **PIN directory** — India Post PIN codes used in address forms.
- **World places** — states, cities and postal codes outside India.
Brands and product families are under Items & Inventory, not here.

## Q: How do I add a custom field?
A: Go to Settings → Custom fields. Add a field to companies, contacts, leads, orders or products. Choose its type (text, number, date, dropdown and more), where it appears, whether it is required, and whether it is restricted. Restricted fields are only seen by people with the **See restricted custom fields** permission. You need the **Manage custom fields** permission.

## Q: What is in the Module settings section?
A: Module settings are screens that belong to one part of the app:
- **Purchase**: Vendor codes, Rebate programmes.
- **Accounting**: Payment collection, Chart of accounts, Close the books, Revenue & Close, Month-end checklist.
- **People**: Holidays & leave, Biometric terminals, Attendance locations, Expense approvals, Salary structure, Wins, awards & prizes, TV screens.
- **IT assets & logistics**: Transporters.
- **Reception**: Reception tablets.
- **Marketing**: Templates & journeys, Suppression list.
Some of these live inside their module but are listed in Settings so you can find them. Each module's own guide explains them.

## Q: Who can open the module settings screens?
A: Each screen has its own permission. Examples: Chart of accounts needs **Change the chart of accounts**; Close the books needs **Lock periods and close the year**; Revenue & Close and Month-end checklist need **Run the month-end close**; Holidays & leave, Attendance locations and Expense approvals need **Manage people records**; Salary structure needs **Run payroll**; Wins needs **Run wins, awards and prizes**; TV screens needs **Put Deskzo on a TV**; Reception tablets needs **Set up reception tablets**; Templates & journeys and Suppression list need **Build campaigns**. Payment collection and Vendor codes need **Change organisation settings**.

## Q: What is in the Data & continuity section?
A: This section has:
- **Import & export** — your data in a spreadsheet, and a spreadsheet back in. Opens with any import or export permission.
- **Old CRM migration** — bring an old CRM's data across (super admin only).
- **Backups** — copies of the database (needs **Take database backups**).
- **Maintenance mode** — take the app down for everyone except admins.
- **Yours** — What I can do, My profile, Notification preferences and the Deskzo app.
The Security and Data guide covers import, export and backups.

## Q: How do I put Deskzo into maintenance mode?
A: 1. Go to Settings → Maintenance mode.
2. Choose **Now** or **At a time I choose**.
3. Choose how long: "Until I switch it off" or until a time.
4. Write what people are told, and check the preview.
5. Click **Switch maintenance mode on now** or **Schedule it**.
Everybody except admins sees the maintenance page. A scheduled maintenance shows a banner from a day before. Click **Switch it off — bring the app back** to end it. You need the **Change organisation settings** permission.

## Q: How do I see what permissions I have?
A: Go to Settings → What I can do. Every user can open it. It lists every permission your account holds and where each one came from (your role, or an exception made for you), and which records you can reach.

## Q: Where do I change my own name, photo, password or two-factor?
A: Go to Settings → My profile. Every user can open it. You can change your own name, photo, password and two-factor there.

## Q: How do I choose which notifications I receive?
A: Go to Settings → Notification preferences. Every user can choose which notices reach them and how. This needs the Notifications module to be switched on.

## Q: What is the Deskzo app setting?
A: Settings → Deskzo app lets you pair your phone with the Deskzo app. Calls with customers then log themselves, and Call buttons ring your phone. It appears only when the Calls module is on and the app is available for your workspace.

## Q: How do I set up a TV to show the wins board?
A: Go to Settings → TV screens. Pair a TV with the code it shows, choose its branch, or take it off. A TV shows only the wins board, needs no sign-in and takes no seat. You need the **Put Deskzo on a TV** permission and the Sales Wins module.

## Q: I can't find a setting I need.
A: Use the search box at the top of the Settings page. If the screen is still missing: you may not have its permission, or its module may be switched off in Settings → Modules, or the module may not be in your plan. Some screens, like Old CRM migration and Unmasking logs, are for the super admin only. Ask your workspace admin.
