# Chromium Tabs

Choose a tab from a connected Microsoft Edge or Google Chrome profile in Orca's local chat composer. The Chromium Tabs MCP tool can read the selected page, click one CSS selector, or fill one text field.

## Setup

1. In a build of Orca that includes Chromium Tabs, open **Settings → Browser → Browser integration** and select **Install**. Review and enable the plugin in **Plugins**. It starts a trusted Node worker and adds the `chromium-tabs` MCP server to local agents.
2. Return to **Browser integration** and select **Open extension folder**. Open **Manage extensions** in Edge or Chrome, enable developer mode, and select **Load unpacked**. Choose the extension folder Orca opened. Repeat in each profile you want to connect.
3. Open the **Chromium Tabs** sidebar panel in Orca and choose **Show pairing code**. Open the **Orca Chromium Tabs** browser extension, paste the code, give the profile a distinct name, and choose **Connect to Orca**. The browser asks for access to HTTP and HTTPS pages.
4. Start a local Orca chat with the `chromium-tabs` MCP server available. Type `@`, filter by the tab title or profile name, and choose a result. Add the task you want the agent to do.

The popup's **Disconnect** button stops sharing that profile. Pair again if the plugin worker restarts. A tab reference expires after 30 minutes and stops working if the browser disconnects or the selected document changes. Internal browser pages, private windows, and remote chats are outside this integration.
