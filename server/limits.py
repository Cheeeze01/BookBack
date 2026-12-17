"""Small, bounded quotas for a single-replica public tester deployment."""
import threading
import time


class ChatLimits:
    def __init__(self):
        self.lock = threading.Lock()
        self.counts = {}

    def allow(self, user_id, hourly=30, daily=1000, now=None):
        now = time.monotonic() if now is None else now
        quotas = [(('user', user_id, int(now // 3600)), hourly, 3600),
                  (('global', int(now // 86400)), daily, 86400)]
        with self.lock:
            self.counts = {key: value for key, value in self.counts.items() if value[1] > now}
            if any(self.counts.get(key, (0, 0))[0] >= maximum for key, maximum, _ in quotas):
                return False
            for key, _, period in quotas:
                count = self.counts.get(key, (0, 0))[0]
                self.counts[key] = (count + 1, (int(now // period) + 1) * period)
            return True
