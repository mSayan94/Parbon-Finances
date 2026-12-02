/** Every Material Symbol the app draws. The font file in src/app/material-symbols.woff2 holds exactly these (scripts/fetch-icons.mjs). */
export const ICON_NAMES = [
  'account_balance', 'account_balance_wallet', 'add', 'admin_panel_settings', 'apps', 'arrow_back', 'arrow_drop_down', 'attach_file', 'battery_full', 'brightness_auto', 'campaign',
  'category', 'check', 'check_circle', 'close', 'cloud_done', 'cloud_off', 'dark_mode', 'desktop_windows', 'donut_small', 'expand_more', 'festival', 'group', 'groups', 'help',
  'history', 'home', 'info', 'inventory_2', 'label', 'lightbulb', 'light_mode', 'logout', 'notifications', 'paid', 'payments', 'person', 'pie_chart', 'policy', 'receipt',
  'receipt_long', 'remove', 'savings', 'schedule', 'search', 'sell', 'signal_cellular_alt', 'smartphone', 'south_west', 'swap_horiz', 'upload_file', 'verified', 'verified_user',
  'visibility', 'volunteer_activism', 'warning', 'widgets', 'wifi', 'north_east', 'more_horiz', 'star', 'interests', 'bookmark', 'edit_note', 'handshake', 'folder_open', 'bar_chart', 'settings',
] as const;
export type IconName = (typeof ICON_NAMES)[number];
