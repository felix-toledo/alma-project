// Names of the music tools (spec 046): one place, so the tools, the guide, the audience rule and the tests cannot drift.
export const SPOTIFY_TOOLS = {
  search: 'spotify_search',
  devices: 'spotify_devices',
  play: 'spotify_play',
  control: 'spotify_control',
  volume: 'spotify_volume',
  transfer: 'spotify_transfer'
} as const

export const MEDIA_TOOLS = { control: 'media_control', nowPlaying: 'media_now_playing' } as const

export const YOUTUBE_TOOL = 'play_on_youtube' as const

export const SPOTIFY_INSTALL_TOOL = 'install_spotify' as const
