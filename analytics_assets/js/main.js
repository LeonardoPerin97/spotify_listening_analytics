if (typeof window !== 'undefined' && window.location?.hash === '#intensita-e-costanza') {
  state.tab = 5;
  state.artistView = 'patterns';
}
presetDates();render();
