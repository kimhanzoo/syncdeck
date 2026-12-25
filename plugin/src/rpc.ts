// Cầu RPC giữa server part (chạy git/python) và panel GUI.
import { Rpc } from '@opencode/plugin/rpc'

const trackRow = {
  type: 'object',
  properties: {
    label: { type: 'string' },
    prefix: { type: 'string' },
    files: { type: 'number' },
    sizeMb: { type: 'string' },
    last: { type: 'string' },
    state: { type: 'string' },
    note: { type: 'string' },
  },
  required: ['label', 'prefix', 'files', 'sizeMb', 'last', 'state', 'note'],
  additionalProperties: false,
}

const result = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    log: { type: 'string' },
    at: { type: 'number' },
  },
  required: ['ok', 'log', 'at'],
  additionalProperties: false,
}

const projectRow = {
  type: 'object',
  properties: {
    ten: { type: 'string' },
    path: { type: 'string' },
    branch: { type: 'string' },
    dirty: { type: 'number' },
    state: { type: 'string' },
    note: { type: 'string' },
  },
  required: ['ten', 'path', 'branch', 'dirty', 'state', 'note'],
  additionalProperties: false,
}

const usbInput = {
  type: 'object',
  properties: { usb: { type: 'string' } },
  additionalProperties: false,
}

export const SyncRpc = Rpc.define({
  id: 'syncdeck',
  methods: {
    status: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          branch: { type: 'string' },
          last: { type: 'string' },
          dirty: { type: 'number' },
          ahead: { type: 'string' },
        },
        required: ['branch', 'last', 'dirty', 'ahead'],
        additionalProperties: false,
      },
    },
    track: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          rows: { type: 'array', items: trackRow },
          autoPull: { type: 'boolean' },
          autoPush: { type: 'boolean' },
          intervalMin: { type: 'number' },
        },
        required: ['rows', 'autoPull', 'autoPush', 'intervalMin'],
        additionalProperties: false,
      },
    },
    memory: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          files: { type: 'number' },
          size: { type: 'number' },
          names: { type: 'array', items: { type: 'string' } },
        },
        required: ['files', 'size', 'names'],
        additionalProperties: false,
      },
    },
    authStatus: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          installed: { type: 'boolean' },
          loggedIn: { type: 'boolean' },
          login: { type: 'string' },
          repoUrl: { type: 'string' },
          repo: { type: 'string' },
          repoExists: { type: 'boolean' },
          ready: { type: 'boolean' },
          loginPending: { type: 'boolean' },
          userCode: { type: 'string' },
          verifyUrl: { type: 'string' },
          loginError: { type: 'string' },
        },
        required: ['installed', 'loggedIn', 'login', 'repoUrl', 'repo', 'repoExists', 'ready', 'loginPending', 'userCode', 'verifyUrl', 'loginError'],
        additionalProperties: false,
      },
    },
    githubLogin: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: result,
    },
    githubCopy: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: result,
    },
    githubOpen: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: result,
    },
    githubInstall: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: result,
    },
    githubSetup: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: result,
    },
    restartApp: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: result,
    },
    preview: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          github: {
            type: 'object',
            properties: {
              hasRepo: { type: 'boolean' },
              behind: { type: 'number' },
              ahead: { type: 'number' },
              last: { type: 'string' },
              error: { type: 'string' },
            },
            required: ['hasRepo', 'behind', 'ahead', 'last', 'error'],
            additionalProperties: false,
          },
          usb: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                letter: { type: 'string' },
                label: { type: 'string' },
                date: { type: 'string' },
                projects: { type: 'number' },
                full: { type: 'boolean' },
                hasConfig: { type: 'boolean' },
                hasDb: { type: 'boolean' },
                sessions: { type: 'number' },
              },
              required: ['letter', 'label', 'date', 'projects', 'full', 'hasConfig', 'hasDb', 'sessions'],
              additionalProperties: false,
            },
          },
        },
        required: ['github', 'usb'],
        additionalProperties: false,
      },
    },
    pull: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: result,
    },
    push: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: result,
    },
    projects: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: { rows: { type: 'array', items: projectRow } },
        required: ['rows'],
        additionalProperties: false,
      },
    },
    donggoi: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: result,
    },
    usbSave: {
      input: usbInput,
      output: result,
    },
    usbOpen: {
      input: usbInput,
      output: result,
    },
    usbDrives: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          drives: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                letter: { type: 'string' },
                label: { type: 'string' },
                hasFolder: { type: 'boolean' },
              },
              required: ['letter', 'label', 'hasFolder'],
              additionalProperties: false,
            },
          },
        },
        required: ['drives'],
        additionalProperties: false,
      },
    },
    start: {
      input: {
        type: 'object',
        properties: {
          method: { type: 'string' },
          data: { type: 'object' },
        },
        required: ['method'],
        additionalProperties: false,
      },
      output: result,
    },
    progress: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          id: { type: 'number' },
          running: { type: 'boolean' },
          kind: { type: 'string' },
          done: { type: 'number' },
          total: { type: 'number' },
          pct: { type: ['number', 'null'] },
          text: { type: 'string' },
          log: { type: 'string' },
          ok: { type: 'boolean' },
          finished: { type: 'boolean' },
        },
        required: ['id', 'running', 'kind', 'done', 'total', 'pct', 'text', 'log', 'ok', 'finished'],
        additionalProperties: false,
      },
    },
    cancel: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: result,
    },
    listSessions: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          data: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
                created_at: { type: 'number' },
                updated_at: { type: ['number', 'null'] },
                onLocal: { type: 'boolean' },
                onGithub: { type: 'boolean' },
                onUsb: { type: 'boolean' },
                size: { type: 'number' },
                model_id: { type: 'string' },
                directory: { type: 'string' },
              },
              required: ['id', 'title', 'created_at', 'onLocal', 'onGithub', 'onUsb', 'size', 'model_id', 'directory'],
              additionalProperties: false,
            },
          },
        },
        required: ['data'],
        additionalProperties: false,
      },
    },
    pullSessions: {
      input: {
        type: 'object',
        properties: { ids: { type: 'array', items: { type: 'string' } } },
        required: ['ids'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          log: { type: 'string' },
          data: {
            type: 'object',
            properties: {
              imported: { type: 'number' },
              skipped: { type: 'number' },
            },
            required: ['imported', 'skipped'],
            additionalProperties: false,
          },
        },
        required: ['ok', 'log', 'data'],
        additionalProperties: false,
      },
    },
    pushSessions: {
      input: {
        type: 'object',
        properties: { ids: { type: 'array', items: { type: 'string' } } },
        required: ['ids'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          log: { type: 'string' },
          data: {
            type: 'object',
            properties: { exported: { type: 'number' } },
            required: ['exported'],
            additionalProperties: false,
          },
        },
        required: ['ok', 'log', 'data'],
        additionalProperties: false,
      },
    },
    exportSessionsToUsb: {
      input: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' } },
          usbPath: { type: 'string' },
        },
        required: ['ids', 'usbPath'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          log: { type: 'string' },
          data: {
            type: 'object',
            properties: {
              exported: { type: 'number' },
              usbPath: { type: 'string' },
            },
            required: ['exported', 'usbPath'],
            additionalProperties: false,
          },
        },
        required: ['ok', 'log', 'data'],
        additionalProperties: false,
      },
    },
    checkUpdate: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          log: { type: 'string' },
          data: {
            type: 'object',
            properties: {
              current: { type: 'string' },
              latest: { type: 'string' },
              hasUpdate: { type: 'boolean' },
              releaseNotes: { type: 'string' },
              downloadUrl: { type: 'string' },
              publishedAt: { type: 'string' },
            },
            required: ['current', 'latest', 'hasUpdate', 'releaseNotes', 'downloadUrl', 'publishedAt'],
            additionalProperties: false,
          },
        },
        required: ['ok', 'log'],
        additionalProperties: false,
      },
    },
    applyUpdate: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: result,
    },
    checkSchemaVersion: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          log: { type: 'string' },
          data: {
            type: 'object',
            properties: {
              current: { type: 'number' },
              latest: { type: 'number' },
              needsMigrate: { type: 'boolean' },
            },
            required: ['current', 'latest', 'needsMigrate'],
            additionalProperties: false,
          },
        },
        required: ['ok', 'log'],
        additionalProperties: false,
      },
    },
    migrateSchema: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          log: { type: 'string' },
          data: {
            type: 'object',
            properties: {
              fromVersion: { type: 'number' },
              toVersion: { type: 'number' },
              migrated: { type: 'boolean' },
            },
            required: ['fromVersion', 'toVersion', 'migrated'],
            additionalProperties: false,
          },
        },
        required: ['ok', 'log'],
        additionalProperties: false,
      },
    },
    getSettings: {
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          log: { type: 'string' },
          at: { type: 'number' },
          data: {
            type: 'object',
            properties: {
              autoPull: { type: 'boolean' },
              autoPush: { type: 'boolean' },
              intervalMin: { type: 'number' },
              autoCheckUpdate: { type: 'boolean' },
              groupBy: { type: 'string' },
              repoUrl: { type: 'string' },
              pushCode: { type: 'boolean' },
              pushData: { type: 'boolean' },
              autoPushUsb: { type: 'boolean' },
              autoPushMode: { type: 'string' },
            },
            additionalProperties: false,
          },
        },
        required: ['ok', 'log', 'at', 'data'],
        additionalProperties: false,
      },
    },
    saveSettings: {
      input: {
        type: 'object',
        properties: {
          autoPull: { type: 'boolean' },
          autoPush: { type: 'boolean' },
          intervalMin: { type: 'number' },
          autoCheckUpdate: { type: 'boolean' },
          groupBy: { type: 'string' },
          repoUrl: { type: 'string' },
          pushCode: { type: 'boolean' },
          pushData: { type: 'boolean' },
          autoPushUsb: { type: 'boolean' },
          autoPushMode: { type: 'string' },
        },
        additionalProperties: false,
      },
      output: result,
    },
  },
  events: {},
})
