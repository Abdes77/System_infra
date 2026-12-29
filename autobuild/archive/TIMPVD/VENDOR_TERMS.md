# monday.com: the published terms, clause by clause

Read on 2026-12-24 (UTC), at the source, public pages only: no account, no API call, no key.

**What this is for.** At a customer's request our product would read that customer's own boards through monday.com's API, with a personal token the customer creates and pastes in. The code is built against a fake and stays off until the owner has had these terms read by a lawyer. **This file quotes; it draws no legal conclusion.**

**The five points looked for**

1. Receiving, collecting or storing a user's token, credentials or login details, or requiring the official sign-in.
2. Use by a competitor, or to build or improve a competing product.
3. Bulk copying, export, scraping, caching or keeping of data.
4. An approved app, a review, a partner agreement or prior written consent.
5. Who may accept on the customer's behalf, and the customer's right to export its own data.

**How the quotations were checked.** Each was searched by a script, character for character, in the text of the page as fetched with curl (invisible characters ignored, spaces evened out). "[…]" marks words left out or a list bullet; spelling mistakes are the page's own. In quotations from the developer site, bold, code marks and link addresses are dropped. An entry whose title starts with "Developer site" is documentation, not one of the contract documents.

**Clauses to show the lawyer first:** 1 to 4 (competition and purpose), then the entries on Terms of Service 2.7, 3.1, 7.1 and 11.4 (the customer's side), Developer Terms 4 and 7 (consent and deletion), and "Method 3" (the pasted token).

## Point 2: use by a competitor, or for a competing product

**1. Terms of Service, section 5.4 (viii) and (ix), Use Restrictions.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "Except as expressly permitted in these Terms, you may not, and shall not allow a User or any third party to: […] (viii) use the Services or Sites for competitive purposes, including to develop or enhance a competing service or product; or (ix) encourage or assist any third party (including other Users) to do any of the foregoing."

Point 2: it names a competing product, and allowing or helping a third party; section 1.1 counts the API as part of "Services".

**2. Developer Terms, section 2, API Access Requirements.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "You may not use or access the API or Services for the purposes of monitoring the availability, performance, or functionality of the API or Services or for any other benchmarking or competitive purpose."

Point 2: "competitive purpose" again, in the document written for those who develop with the API.

**3. Acceptable Use Policy, section 1 and 1.7.**
https://monday.com/l/legal/acceptable-use-policy/ · read 2026-12-24 · last updated: December 20, 2023

> "You represent and warrant that you shall not, and shall not cause or allow any third party to: […] Use the Services to perform any illegal, unlawful, fraudulent or deceptive activities or for competitive purposes;"

Point 2: "competitive purposes" again, here without a definition or example.

**4. Terms of Service, section 5.6, API Use.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "Without derogating from Sections 5.1 through 5.4 hereof, you may only access and use our API for Customer’s internal business purposes, in order to create interoperability and integration between the Services and other products, services or systems you and/or Customer use internally. When using the API you should follow our relevant Developer Terms."

Points 2 and 5: it says what the customer may use the API for, and keeps 5.4 in force beside it.

**5. Terms of Service, section 5.3, Your Access and Use Rights.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "we grant you a limited, worldwide, non-exclusive, non-transferable right to access and use the Services and Sites, during the applicable Subscription Term, solely for Customer’s internal business purposes."

Points 2 and 5: the customer's right is for its own business, cannot be transferred, and lasts as long as the subscription.

**6. Terms of Service, section 22.5, Assignment.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "you may assign these Terms to your successor entity or person, resulting from a merger, acquisition, or sale of all or substantially all of your assets or voting rights, except for an assignment to a competitor of monday.com,"

Point 2: the only other place where the Terms of Service name a competitor; it is about taking over the contract, not about data.

## Point 1: the user's token, credentials and the official sign-in

**7. Terms of Service, section 2.2 (ii) and (iii), Your Registration Information.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "(ii) acknowledge that it is your responsibility to ensure that your password remains confidential and secure; (iii) agree that you are fully responsible for all activities that occur under your Account, User Profile and password, including any integration or any other use of third party products or services (and associated disclosure of data) in connection with the Services;"

Points 1 and 5: it speaks of the password, not of the API token, and makes the customer responsible for integrations.

**8. Developer site, "Choosing an authentication method", part: "Method 3: Using a user’s global API token".**
https://developer.monday.com/apps/docs/choosing-auth · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2026-11-26

> "Any app that utilizes this authentication method will not be approved for our marketplace."

Points 1 and 4: an app that works with a pasted personal token cannot be in the marketplace.

**9. Developer site, "Choosing an authentication method", part: "Method 3: Using a user’s global API token".**
https://developer.monday.com/apps/docs/choosing-auth · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2026-11-26

> "If you’re looking to build a quick app that prioritizes easy development over security (for example, something only your team uses), you can store a user’s API token."

Point 1: the page describes storing a user's token as possible.

**10. Developer site, "Choosing an authentication method", part: "Method 3: Using a user’s global API token".**
https://developer.monday.com/apps/docs/choosing-auth · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2026-11-26

> "We don’t recommend this method for most apps, for the following reasons: […] The API token is not scoped (ie, it can do everything)"

Point 1: monday.com advises against it for most apps.

**11. Developer site, "Authenticate with an API token" (about the MCP server), part: body text and "Warning".**
https://developer.monday.com/api-reference/docs/mcp-api-token · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2026-10-08

> "Personal tokens mirror your UI permissions, so the MCP server can access everything your user can — and nothing more. This is ideal for individual development, but not for integrations used by other people. […] Never share your API token or commit it to version control."

Point 1: it tells the user not to share the token; the page is about the MCP server, not about the API we call.

**12. Developer site, "Build on monday.com with AI", part: "Token strategy".**
https://developer.monday.com/api-reference/docs/build-on-monday-with-ai · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2026-12-23

> "Personal tokens mirror your UI permissions. Use for individual development. […] App tokens have explicit permission scopes (e.g., boards:read, boards:write). Use for production apps and agents that should have minimum required access. […] Token lifecycle management (storage, rotation, revocation) is the developer's responsibility."

Point 1: personal tokens for a person's own development, app tokens for production.

**13. Developer site, "Make your MCP integration publicly available", part: introduction.**
https://developer.monday.com/api-reference/docs/mcp-dynamic-client-registration · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2026-12-17

> "A personal API token or an OAuth app is enough for personal use, internal tools, and testing. To let other monday.com accounts connect your MCP client — as a product feature, a custom integration, or a partner integration — register it"

Points 1 and 4: for MCP clients only, a product feature for other accounts is to be registered.

**14. Developer site, "Authentication", part: "Token permissions".**
https://developer.monday.com/api-reference/docs/authentication · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2026-10-06

> "while personal tokens have all permission scopes."

Point 1: a pasted personal token can also write; the page offers no read-only one.

**15. Developer site, "Migrating to OAuth 2.1", part: "Migrate before API version 2027-04".**
https://developer.monday.com/apps/docs/migrating-to-the-new-oauth-flow · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2026-11-26

> "Starting with API version 2027-04, the monday API accepts only OAuth 2.1 tokens. Requests that use OAuth 2.0 tokens with 2027-04 or later return 401 Unauthorized"

Point 1: the page does not say whether personal tokens still work from that version on (current from 1 April 2027).

**16. Developer Terms, section 7(c), Security.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "In addition, you shall adhere to the security requirements set forth in the app developer documentation and any other requirements provided to you by monday.com."

Points 1 and 4: the words "app developer documentation" link to the page of the next two entries.

**17. Developer site, "Privacy and security" (marketplace requirements), part: requirement on authentication.**
https://developer.monday.com/apps/docs/privacy-and-security · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2025-12-02

> "Implement one of the following three secured authentication flows and answer the relevant questions: […] OAuth"

Points 1 and 4: the three listed are OAuth and two forms of monday.com's "Seamless Authentication", a pasted personal token is not among them; the page calls itself the requirements for the marketplace.

**18. Developer site, "Privacy and security" (marketplace requirements), part: requirement on tokens.**
https://developer.monday.com/apps/docs/privacy-and-security · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2025-12-02

> "Tokens must be encrypted. Provide supporting evidence and describe how the app stores tokens."

Point 1: how a stored token is to be kept, on the same page of marketplace requirements.

**19. Developer Terms, section 6, Acceptable Use.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "avoid, bypass, remove, deactivate, impair, descramble or otherwise circumvent any technological measure implemented by monday.com or any of monday.com’s providers or any other third party (including another user) to protect the Services;"

Point 1: a general ban on going around protections ("you agree that your Apps will not"); it does not mention tokens.

## Point 3: bulk copying, export, scraping, caching and keeping

**20. Acceptable Use Policy, section 1.1.**
https://monday.com/l/legal/acceptable-use-policy/ · read 2026-12-24 · last updated: December 20, 2023

> "Access (or attempt to access), tamper with, reverse engineer, export, download or search any portion of the Services and/or its underlying or related infrastructures, systems, networks and technologies (“Systems”), by any means other than through the interface that is provided by us in connection with the Services or the Systems (e.g. scraping, spidering or crawling);"

Point 3: export and download only through the interface monday.com provides; scraping is named as not allowed.

**21. Acceptable Use Policy, section 1.3.**
https://monday.com/l/legal/acceptable-use-policy/ · read 2026-12-24 · last updated: December 20, 2023

> "Attempt to disrupt or overwhelm our infrastructure by imposing unreasonable requests or burdens on our resources (e.g. using “bots” or other automated systems to send requests to our servers at a rate beyond what could be sent by a human user during the same period of time);"

Point 3: the speed of automated requests.

**22. Acceptable Use Policy, section 1.13.**
https://monday.com/l/legal/acceptable-use-policy/ · read 2026-12-24 · last updated: December 20, 2023

> "misuse or otherwise use the Services or the Systems in an excessive manner compared to the anticipated standard of use (examined at our sole discretion),"

Point 3: heavy use, judged by monday.com.

**23. Terms of Service, section 5.4 (v), Use Restrictions.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "(v) take any action that imposes or may impose (at monday.com’s sole discretion) an unreasonable or disproportionately large load on the monday.com infrastructure or infrastructure which supports the Sites or Services"

Point 3: the load of a large read, judged by monday.com.

**24. Terms of Service, section 8.7, Excessive Usage.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "to offer the Services in different pricing and/or impose additional fees (including requiring an Upgrade), or other restrictions as for the upload, storage, download and/or use of the Services, including, without limitation, restrictions on Third Party Services,"

Point 3: what monday.com may do about excessive use, against the customer.

**25. Developer Terms, section 2, API Access Requirements.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "You agree to abide by any limitations on access, calls, or use of the API or Services (any “Service Limits”) that may be set by monday.com and will not attempt to circumvent such Service Limits without the separate prior written consent of monday.com."

Points 3 and 4: the call limits hold, and going around them needs written consent.

**26. Developer Terms, section 4, Your App.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "You must obtain the explicit consent of the end user before collecting, using, posting, or sharing any Customer Data obtained through the API on an end user’s behalf. Mere authorization of your application by the end user does not constitute consent. In no event shall you or the App engage in any transmission, storage, accessor other use of Customer Data outside the scope of what the end user consented."

Points 3 and 5: an explicit consent besides the connection itself, and nothing outside its scope ("accessor" is the page's spelling).

**27. Developer Terms, section 6, Acceptable Use.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "collect or store any personally identifiable information from the Services from other users of the Services without their express permission;"

Points 3 and 5: personal details of other users of the service ("you agree that your Apps will not"), such as the people of a board.

**28. Developer Terms, section 7(b), Use of End User Data.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "use, process, share, transfer and limit data collected from API calls to End User Data as has been specifically authorized by the end user or that is necessary and lawfully authorized for usage for the purposes of providing and improving the functionality of your App,"

Point 3: what data read through the API may be used for.

**29. Developer Terms, section 7(e), Deletion of End User Data upon App Deactivation.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "When we or an end user de-authorizes, deactivates, uninstalls or otherwise terminates an App, you shall either: (1) permanently delete all End User Data and any meta-data that was collected, transmitted, created or received by the App, within 30 days; or (2) Obtain express, written consent from the end user to retain End User Data longer than 30 days, provided such consent is clear and explicit."

Points 3 and 5: keeping the moved data after the connection ends needs the customer's express written consent.

**30. Developer Terms, section 7(e), Deletion of End User Data upon App Deactivation.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "End User Data must be deleted at any time an end user withdraws their consent to the collection and use of the End User Data. You must notify monday.com at"

Point 3: deletion on withdrawal, and a notice to monday.com about deletion or the further consent (the address is hidden on the page).

**31. Developer site, "Privacy and security" (marketplace requirements), part: requirement on ending an app.**
https://developer.monday.com/apps/docs/privacy-and-security · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2025-12-02

> "Permanently delete all end‑user data and any metadata that was collected, transmitted, created, or received by the app within 10 days"

Point 3: marketplace apps have 10 days here, where the Developer Terms say 30.

**32. Developer Terms, section 5, Services Data.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "Results, usage statistics, data, or information (in the aggregate or otherwise) derived from your or your App’s use of the API, SDK or Services (“Services Data”) may be used only for your internal business purposes."

Points 2 and 3: a limit on what may be done with data derived from using the API.

**33. Developer Terms, section 10, Term and Termination.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "you will, within fifteen (15) days of termination, destroy all copies of the API, SDK and Services Data and any confidential information of monday.com."

Point 3: what must go when the Developer Terms end.

## Point 4: approved app, review, partner agreement, written consent

**34. Developer Terms, section 1, API License.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "monday.com grants you a limited, non-transferable, nonexclusive, revocable royalty-free license, without a right to sublicense, to use the API to develop, implement, integrate, and interface your application (“App“) with the monday.com Services as defined in our Terms of Service and distribute Your App to end users that are also customers of monday.com Service."

Points 2 and 4: the permission a maker of an app gets; the sentence asks for no review.

**35. Developer Terms, section 1, License Restrictions.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "Except as expressly authorized under these Terms, you may not: (a) use, copy, modify, display, distribute, transfer, or sublicense any portion of the API or SDK; (b) make the functionality of the API or SDK available to any third party through any means, including, without limitation, any hosting, application services provider, service bureau, or other type of service;"

Point 4: the limits of that permission for a hosted service.

**36. Developer Terms, section 4, Your App.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "If you offer your App for use by others outside your organization, you agree to do so only subject to the terms of a user agreement (“EULA”) and privacy policy (“Privacy Policy”) for your App, which will be presented to users before they download or access your App."

Point 4: what an app for others must show its users first.

**37. Developer Terms, section 7(d), Incident Notification.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "you shall promptly notify monday.com, and in no event later than 24 hours of first being aware of such Incident, and such notification must be prior to any notification to the end users."

Points 1 and 4: a duty towards monday.com after a data incident, ahead of telling the customer.

**38. Developer Terms, section 10, Term and Termination.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "If you breach any term or condition of this Terms, monday.com may, at its sole discretion, without notice: (a) suspend your and your App’s access to the API, SKI or Services;"

Point 4: how access can end ("SKI" is the page's spelling); without a breach it is thirty days' notice.

**39. Terms of Service, section 5.6, API Use.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "We reserve the right at any time to modify or discontinue, temporarily or permanently, your and/or Customer’s access to the API (or any part of it) with or without notice."

Point 4: API access can be withdrawn from the customer at any time.

**40. Developer site, "Install and share your apps", part: "Community".**
https://developer.monday.com/apps/docs/install-and-share-your-apps · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2025-10-23

> "You can still share your app publicly to reach new users if you don't want to list it in the marketplace! […] Please note that applications without monday approval will show a banner to indicate that the monday.com team hasn't vetted them"

Point 4: an app can be shared without the review, with a banner.

**41. Developer site, "Install and share your apps", part: "Public apps".**
https://developer.monday.com/apps/docs/install-and-share-your-apps · read 2026-12-24 · last updated: none in the text; the page file says "updatedAt" 2025-10-23

> "Accept the developer terms and click Share App."

Point 4: sharing an app with other accounts includes accepting the developer terms.

**42. monday.com Marketplace Listing Terms, section introduction.**
https://monday.com/l/marketplace-developers/monday-com-marketplace-listing-terms/ · read 2026-12-24 · last updated: August 28, 2024

> "You hereby accept these terms by either submitting an App, listing an App, offering solutions interoperable with our Service, or otherwise using the monday.com Marketplace or any part thereof,"

Point 4: "offering solutions interoperable with our Service" is named as a way of accepting; the same introduction describes "you" as the provider of an app available via the marketplace.

**43. monday.com Marketplace Listing Terms, section 2(a), Submitting your App for an App Review.**
https://monday.com/l/marketplace-developers/monday-com-marketplace-listing-terms/ · read 2026-12-24 · last updated: August 28, 2024

> "We reserve the right to […] approve or reject any App, at any time and at our sole discretion."

Point 4: the review, for apps in the marketplace.

**44. monday.com Marketplace Listing Terms, section 8(h), Your Representations and Warranties.**
https://monday.com/l/marketplace-developers/monday-com-marketplace-listing-terms/ · read 2026-12-24 · last updated: August 28, 2024

> "You will not access or use in any unauthorized manner monday.com’s API, SDK, monday.com Services, or monday.com’s, Users Data (as defined below)."

Points 1 and 4: a promise by the maker of a marketplace app.

**45. monday.com Marketplace Listing Terms, section 12(a), Collection of User Data.**
https://monday.com/l/marketplace-developers/monday-com-marketplace-listing-terms/ · read 2026-12-24 · last updated: August 28, 2024

> "You are responsible for obtaining all necessary permissions and consents from your App Users regarding any access, collection, storage, transmission, use, disclosure, sharing, or other processing of any Customer Data,"

Points 3 and 5: consents for the data a marketplace app reads.

**46. monday.com Marketplace Listing Terms, section 12(e), Deletion of App User Data.**
https://monday.com/l/marketplace-developers/monday-com-marketplace-listing-terms/ · read 2026-12-24 · last updated: August 28, 2024

> "you shall delete all User Data within thirty (30) days, except where retention is required by law or you have obtained clear express and, written consent from Users to retain User Data for a longer period."

Point 3: the 30 days again, for marketplace apps.

## Point 5: who may accept for the customer, and the customer's own data

**47. Terms of Service, section introduction.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "In case you represent your employer or any other entity, you hereby represent that (i) you have full legal authority to bind your employer or such entity (as applicable) to these Terms;"

Point 5: who may accept for a company.

**48. Terms of Service, section introduction.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "PLEASE NOTE THAT YOU ARE DEEMED AS AN AUTHORIZED REPRESENTATIVE OF YOUR EMPLOYER OR AN ENTITY (AS APPLICABLE): (I) IF YOU ARE USING YOUR EMPLOYER OR AN ENTITY’S EMAIL ADDRESS IN REGISTERING INTO THE SERVICE; OR (II) IF YOU ARE AN ADMIN (AS DEFINED BELOW)."

Point 5: when someone counts as authorised.

**49. Terms of Service, section 2.4, Account Admins.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "The Admin(s) of an Account are, severally and jointly, deemed as the authorized representatives of the Customer, and any decision or action made by any Admin, is deemed as a decision or action of Customer."

Point 5: an account administrator acts for the customer.

**50. Terms of Service, section 2.4, Account Admins.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "(iii) manage the access to, control, remove, share posts or otherwise change, all or part of the Customer Data (as defined below); […] and (v) integrate or disable integration with Third Party Services."

Point 5: the administrator's powers include data access and integrations.

**51. Terms of Service, section 2.6, Customer Responsible for Users.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "any action taken by a User of Customer’s Account, is deemed by us as an authorized action by Customer,"

Point 5: what a user who is not an administrator does also counts as the customer's act.

**52. Terms of Service, section 2.7, Responsibility for Third Party Agents.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "If you authorize and/or instruct any third party automated systems, AI agents, scripts, or other third party tools to access, or use the Services under or in connection with your Account (“Third Party Agents”) then such use and actions taken by any such Third Party Agents are deemed to be authorized by you and are made at your request and/or instruction,"

Points 1 and 5: the terms foresee a third party's tool working in the customer's account, at the customer's request.

**53. Terms of Service, section 2.7, Responsibility for Third Party Agents.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "You acknowledge and agree that you are responsible for […] (ii) the activities of such Third Party Agents within the Account and compliance with these Terms, including the Acceptable Use Policy,"

Points 2 and 5: the customer answers for that tool keeping to these terms, the clauses of point 2 included.

**54. Terms of Service, section 2.7, Responsibility for Third Party Agents.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "Any such access to the Services by such Third Party Agents is provided at monday.com’s sole discretion and may be suspended, limited, or terminated at any time, with or without notice."

Points 4 and 5: that access can be stopped at any time.

**55. Terms of Service, section 3.1, Customer Data.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "Customer retains all right, title, interest and control, in and to the Customer Data, in the form submitted to the Services."

Point 5: whose data it is.

**56. Terms of Service, section 12.1, Confidential Information.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "(i) Customer Data is regarded as Customer’s Confidential Information, and (ii) our Site, Services, Trial Services and/or Pre-Released Services, inclusive of their underlying technology, and their respective performance information, as well as any data, reports and materials we provided to you in connection with your evaluation or use of the Services, are regarded as our Confidential Information."

Points 3 and 5: it separates the customer's data from what monday.com calls its own.

**57. Terms of Service, section 7.1, Third Party Services.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "third party applications and widgets offered via our integrations offering, or which you decide to connect through our API or the Services (collectively, “Third Party Services”)."

Points 4 and 5: a service the customer itself connects through the API is foreseen, beside those monday.com offers.

**58. Terms of Service, section 7.3, Integration and connections with a Third Party Service and your Customer Data.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "You hereby acknowledge that any access, collection, transmission, processing, storage or any other use of data, including the Customer Data, by a Third Party Services, is governed by the Third Party Agreement,"

Points 3 and 5: the contract between the customer and the connected service governs what that service does with the data.

**59. Terms of Service, section 11.4, Effect of Termination of Services.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "It is Customer’s sole liability to export the Customer Data prior to such termination or expiration."

Points 3 and 5: exporting before leaving is the customer's own task; the clause names no way of doing it.

**60. Terms of Service, section 11.4, Effect of Termination of Services.**
https://monday.com/l/legal/tos/ · read 2026-12-24 · last updated: May 05, 2026

> "Customer may still be able to make a limited use of the Services in order to export the Customer Data ( “Read-Only Mode”), but note that we are not under any obligation to maintain the Read-Only Mode period,"

Points 3 and 5: export after the end is possible but not promised.

**61. Data Processing Addendum, section 8, Return and Deletion of Personal Data.**
https://monday.com/l/privacy/dpa/ · read 2026-12-24 · last updated: December 20, 2023

> "Processor upon notice by Customer, shall delete or return to Customer all the Personal Data it Processes on behalf of the Customer in the manner described in the Agreement, unless laws applicable to Processor requires or permits otherwise."

Point 5: return of personal data to the customer after the contract ends.

**62. Data Processing Addendum, section 2.3 (d), Processor’s Processing of Personal Data.**
https://monday.com/l/privacy/dpa/ · read 2026-12-24 · last updated: December 20, 2023

> "to share Personal Data with, or receive Personal Data from, third parties in accordance with Customer’s instructions and/or pursuant to Customer’s use of the Services (e.g. integrations between Services and any services provided by third parties"

Point 5: sharing with a third party on the customer's instruction is foreseen.

**63. monday.com & the GDPR and UK GDPR, part: "Data Subject Rights".**
https://monday.com/l/privacy/monday-com-is-gdpr-ready/ · read 2026-12-24 · last updated: May 11, 2026

> "We provide tools and functionality designed to support Customers in responding to data subject requests to exercise their privacy rights (e.g., correction, deletion, portability),"

Point 5: portability, for the persons in the data; an information page, not a contract.

**64. Developer Terms, section introduction.**
https://monday.com/l/marketplace-developers/developer-terms/ · read 2026-12-24 · last updated: October 16, 2020

> "YOU ACKNOWLEDGE THAT THE TERMS ARE BINDING, AND YOU AFFIRM AND SIGNIFY YOUR CONSENT TO THE TERMS, BY EITHER: (I) CLICKING ON A BUTTON OR CHECKING A CHECKBOX FOR THE ACCEPTANCE OF THE TERMS; OR (II) ACCESSING OR USING THE API AND DOWNLOADING, INSTALLING OR USING THE SDK, WHICHEVER IS EARLIER"

Points 4 and 5: using the API is named as a way of accepting the Developer Terms.

**65. Marketplace Terms of Service, section 3, Third Party Apps Are Not Part of Our Service.**
https://monday.com/l/marketplace-developers/marketplace-terms-of-service/ · read 2026-12-24 · last updated: February 21, 2022

> "Whenever you enable or use a Third Party App, you are contracting directly with the Third Party Provider of such App, under terms and conditions concluded between you and such Third Party."

Point 5: for marketplace apps, the customer contracts with the app's maker.

## Looked for and not found

- **A rule on personal API tokens in the contracts.** The word "token" does not occur in the Terms of Service, Developer Terms, Acceptable Use Policy, Marketplace Terms of Service or Marketplace Listing Terms. What monday.com says about pasted tokens is only on the developer site.
- **A sentence in those contracts that requires the official sign-in (OAuth)** for reading an account through the API. OAuth occurs once in them, in Marketplace Listing Terms 8(e), about showing the owner's name.
- **A sentence on moving to another product or helping a customer to leave**, for or against. "Migrate" does not occur in the five documents.
- **A definition of "competitive purposes" or of "competitor".**
- **A sentence saying that a customer may export its data through another company's tool.** Terms of Service 11.4 puts the export on the customer and names no way.
- **A clause on caching**, or a time limit on keeping data while the connection exists; the limits found start when it ends.
- **A separate document called "API terms".** The Developer Terms cover the API; `/terms/api` and `/l/legal/api-terms/` answer 404.
- **A switching or data portability addendum** (such as one for the EU Data Act) in the list of legal pages.
- **A review or approval needed merely to call the API.** The reviews found concern the marketplace.

## What was read, and what was not

- **Read in full:** Terms of Service, Developer Terms, Acceptable Use Policy, Marketplace Terms of Service, Marketplace Listing Terms, and the developer pages quoted above on authentication, tokens, privacy and security.
- **Searched by words (compete, export, scrape, token, credential, API and the like), nothing further quoted:** Privacy Policy (October 01, 2026), monday AI Terms (May 05, 2026), AI Acceptable Use Policies (June 16, 2025), Specific Services Terms (August 20, 2026), Additional Services Terms (December 20, 2023; its section 5.1 applies Terms of Service 5.4 to those services), Service Level Agreement, Copyright Policy, monday Spaces, WorkCanvas, monday code and Partner Distribution Program terms, the May 2026 notice on the changed terms, and 282 guide pages of `developer.monday.com` (there: compete, scrape, export, personal or global token, terms, private and public apps). The Data Processing Addendum and the GDPR page were searched the same way and are quoted above.
- **Terms the developer site links to:** Terms of Service, Developer Terms, Marketplace Listing Terms, Privacy Policy and Copyright Policy.
- **Refused:** `support.monday.com` answers 403. The Terms of Service (2.4 and 2.5) point there for the rights of administrators and the types of users. It was not tried another way.
- **Missing (404):** `https://monday.com/terms/developer-terms`, which the Marketplace Listing Terms link to (the Developer Terms were read at their present address), and three guide pages in the site's own index, `claude-ema-advanced-tab`, `claude-ema-setup-modal` and `copilot-studio-add-mcp-server`.
- **Not opened:** the HIPAA agreement, the standard contractual clauses, the brand guidelines, the open source list, the channel partner and reseller programme pages, and the reference pages of single API calls.
- **Cannot be known from public pages:** whether a given customer has its own signed agreement with monday.com, and what the screens show when a token is created or an app is shared.

## Ready-made entry for `docs/HUMAN_TODO.md`

```markdown
12.TIMPVD-1 (**owner, first**) **Have a lawyer read monday.com's terms.** The clause that matters most is Terms of Service 5.4 (viii) and (ix): the customer may not "use the Services or Sites for competitive purposes, including to develop or enhance a competing service or product", nor "encourage or assist any third party" to do so. The Developer Terms, section 2, bar using the API for a "competitive purpose". The question: may a competing CRM, at a customer's written request, read that customer's own boards through the API to move the data over? All clauses, word for word with addresses: `autobuild/VENDOR_TERMS.md`. Until you have answered, the monday.com connection stays off, no app is registered and no live check is run. The import from an exported file does not wait for this.
   - Ask too: may the customer paste a personal token? monday.com's developer page on its MCP server says "Never share your API token", and an app that works that way is not approved for its marketplace; the contracts themselves do not mention tokens.
   - Ask too: which written consent the customer gives, and who signs it (Developer Terms 4 and 7(e); Terms of Service 2.4 and 2.7).
   - On the customer's side: it keeps "all right, title, interest and control" in its data (3.1) and must export it itself before leaving (11.4).
   - Confirm: a yes or no for monday.com is an `OWNER:` line of `docs/DECISIONS.md`. On a no, the connection stays off.
```
