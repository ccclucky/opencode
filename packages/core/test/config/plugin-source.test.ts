import { expect } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { Document, Info } from "@opencode/schema/config"
import { Config } from "@opencode/core/config"
import { ConfigPluginSource } from "@opencode/core/config/plugin/source"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Location } from "@opencode/core/location"
import { AbsolutePath } from "@opencode/core/schema"
import { Watcher } from "@opencode/core/filesystem/watcher"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { Effect, Layer, Stream } from "effect"
import { location } from "../fixture/location"
import { tmpdirScoped } from "../fixture/tmpdir"
import { testEffect } from "../lib/effect"

const it = testEffect(Layer.empty)

it.live("expands ~ for configured local plugins so they load as a local folder", () =>
  Effect.gen(function* () {
    const project = yield* tmpdirScoped()
    const home = yield* tmpdirScoped()
    const plugin = path.join(home.path, "rel", "p")
    yield* Effect.promise(async () => {
      await fs.mkdir(plugin, { recursive: true })
      await Bun.write(path.join(plugin, "index.js"), 'export default { id: "probe", setup() { return () => {} } }')
    })
    const document = new Document({
      type: "document",
      path: AbsolutePath.make(path.join(project.path, "opencode.json")),
      info: new Info({ plugins: ["~/rel/p"] }),
    })
    const deps = Layer.mergeAll(
      AppNodeBuilder.build(FSUtil.node),
      Layer.succeed(
        Config.Service,
        Config.Service.of({
          entries: () => Effect.succeed([document]),
          changes: () => Stream.never,
        }),
      ),
      Layer.succeed(Global.Service, Global.make({ home: home.path })),
      Layer.succeed(
        Location.Service,
        Location.Service.of(location(Location.Ref.make({ directory: AbsolutePath.make(project.path) }))),
      ),
      Layer.succeed(Watcher.Service, Watcher.Service.of({ subscribe: () => Effect.succeed(Stream.never) })),
    )
    const operations = yield* ConfigPluginSource.Service.pipe(
      Effect.flatMap((service) => service.operations()),
      Effect.provide(Layer.provide(ConfigPluginSource.layer, deps)),
    )
    expect(operations).toMatchObject([{ type: "add", target: plugin }])
  }),
)
