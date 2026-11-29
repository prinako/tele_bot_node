# Project documentation

Tele Bot Node records shared bills and PIX details. It records payment confirmations; it does not initiate bank transfers or verify that a PIX transaction settled.

| Guide | Audience and contents |
| --- | --- |
| [Getting started](getting-started.md) | Local development, home-lab deployment, upgrade steps |
| [Architecture](architecture.md) | Components, database, request and identity flow |
| [Configuration](configuration.md) | Environment variables and browser origins |
| [Security](security.md) | Login, bot trust boundary, permission matrix and limitations |
| [API](api.md) | Authentication, endpoint access, responses |
| [Development](development.md) | Skills, tests, CI and current backlog |
| [Telegram v2](telegram-v2.md) | SDK boundary, middleware routing, polling lifecycle and real-package verification |
| [Project review implementation](project-review-implementation.md) | Ordered fixes, policy decisions, acceptance tests and validation results |
| [Codebase analysis tasks](codebase-analysis-tasks.md) | Follow-up fixes from the full codebase analysis, decisions needed and validation results |

These pages describe the implementation in this branch. Unfinished behavior is explicitly identified in the development guide.
