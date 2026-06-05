const { MAX_RECORDS } = require('./config');

function createRecordStore() {
  const records = [];
  const subscribers = new Set();

  function publish(message) {
    for (const subscriber of subscribers) {
      subscriber(message);
    }
  }

  return {
    add(record) {
      records.unshift(record);

      if (records.length > MAX_RECORDS) {
        records.length = MAX_RECORDS;
      }

      publish({ type: 'request', record });
    },

    clear() {
      records.length = 0;
      publish({ type: 'clear' });
    },

    getRecords() {
      return records;
    },

    subscribe(subscriber) {
      subscribers.add(subscriber);
      return () => subscribers.delete(subscriber);
    },
  };
}

module.exports = {
  createRecordStore,
};
