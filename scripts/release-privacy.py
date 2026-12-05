"""Scan indexed Git blobs for likely local saves, player data, and credentials."""

from collections import Counter
from hashlib import sha256
from pathlib import Path
import re
import subprocess
import sys

REPOSITORY = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPOSITORY / "deploy"))
from release import PRIVATE_BYTES, contains_steam_id, looks_like_local_export

LOCAL_DIRECTORIES = {b".private", b"private", b".artifacts", b"test-results", b"playwright-report"}
LOCAL_FILENAME = re.compile(
    rb"^(?:\.env(?:$|[._-])|id_(?:rsa|dsa|ecdsa|ed25519)(?:$|[._-])|nr0000(?:$|[._-]))"
    rb"|\.(?:sl2|co2)[^.]*$|\.(?:sl2|co2|bak|pem|key|p12|pfx|log|zip|tar|gz|7z)(?:$|\.)",
)
PEM_PAYLOAD = re.compile(
    rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----\r?\n[A-Za-z0-9+/=]{16,}"
)


# Exact reviewed blobs. Updating an illustration requires reviewing its new image bytes.
REVIEWED_BINARIES = {
    b"src/domain/integrity/compare.wasm": "50b2710872fb76d0b7ea525556756cb839db9f7af714585655ba700dbbfd1add",
    b"src/assets/heroes/duchess.webp": "e15fbfc305e40a69bf79645f24f73273ebb9b2ee4f7f2b1e34f63f147f04c7b8",
    b"src/assets/heroes/executor.webp": "1b1f4406302f577d8fd8fb3b65ad978278cd816d4297e7b92eb6f66b7e1e2b26",
    b"src/assets/heroes/guardian.webp": "3745faf6f9cc55c84fbb021ee460f371b04c4f3a60deb69f51e2d516792deb8e",
    b"src/assets/heroes/ironeye.webp": "3bcfc0e07b536284958f1861840526ec89f53d1a9285573bb478d6e031e58c70",
    b"src/assets/heroes/raider.webp": "d97f64b7bbaabc5a509213508145d4418889108992349b51afca0ae48a19b404",
    b"src/assets/heroes/recluse.webp": "ca0ad13dca37995f76a37c46c820df7d7a75cb427069231b170b78bca1c954db",
    b"src/assets/heroes/revenant.webp": "771d7c5b8b5140f279c0f8bdf506f8b65fb925ef1e488812bf68b4e3b86c0396",
    b"src/assets/heroes/scholar.webp": "ad47288ae5bac6b1752732acb3873ac4dd2e44b5373751d55dfd69773e009c58",
    b"src/assets/heroes/undertaker.webp": "20992b0d7f8ec7d07e37a64990c8ffd9d3c6561b883003cdc6aada78b64441c4",
    b"src/assets/heroes/wylder.webp": "f56a5a90c7ccaa13b3b36e115b62dc9b2768c8a9b25627dc1b4cb9fae8242d21",
    b"src/assets/nightlords/adel.webp": "e54d748ac657c7b34b6aa4a2d0c3cc01ee757017b5c89fc7fc2df13cfd7126ef",
    b"src/assets/nightlords/caligo.webp": "e37e0bf10b88376693d3ce218a09d99f916778f23f6fcf24fb92f1cfb566cafd",
    b"src/assets/nightlords/fulghor.webp": "35940664ece27f52f4b5a3f21ddf328691252d7c1deb46f255f210c9c8c7aa2f",
    b"src/assets/nightlords/gladius.webp": "b18db221e53b7591aec717489be9d28456d911e5af84c30941e014353274e1df",
    b"src/assets/nightlords/gnoster.webp": "bce9f03cf85612ac255d761451ca9ee6184e58c3bcc7dbe94c1f9b49c80ca8f2",
    b"src/assets/nightlords/harmonia.webp": "aebad3b5f9db520ebe8550d6928c6128f5fce537b374131502c42d86366b47f1",
    b"src/assets/nightlords/heolstor.webp": "0a0a7d76a00ff0d362b4a77916345f180277d03cc3ac836bca77b41c1430a0e9",
    b"src/assets/nightlords/libra.webp": "ff661a8b448c88508237718f78a3fa32bc0949cd4094e22912f8e09f2fd1c816",
    b"src/assets/nightlords/maris.webp": "775c35a66bf7d3d6be020ae10d531a7c15788d75f8ab2d5f0f5c4c0247c3705a",
    b"src/assets/nightlords/straghess.webp": "6949924b96fda783702136aae85c71574b63543272572ac25afb574737d1d2a8",
    b"src/assets/bosses/ancient-dragon.webp": "14d53755a68dcf1e25bb618fa32331f48d1c485f3f72d10f771e777c260c80a3",
    b"src/assets/bosses/battlefield-commander.webp": "6ba861199262891b5e3c0f58c8eee871a3ee82d3bd3080c50090b85761a8a707",
    b"src/assets/bosses/bell-bearing-hunter.webp": "13b235510bae8f385dd8482c4c4353640bf8bf7913e6f45ef52859885fc1139d",
    b"src/assets/bosses/centipede-demon.webp": "2415603873e19b379e255d338e003de791878d25f71e026ff0dfdf6122341727",
    b"src/assets/bosses/crucible-knight-and-golden-hippopotamus.webp": "da1e1c5bf2d0e02cdfe97e6d31138981ff2a6c9b72c47b52575c9f5e59a75dba",
    b"src/assets/bosses/curseblade-and-divine-beast-warrior.webp": "30b53c7bf2b6a2c05bb70e8ccc2ac2a84bcd528f2a17a54b49b06ea4bc3e7e4e",
    b"src/assets/bosses/death-knights.webp": "aedb5f4478a04217ccc34c2052c8d03d481b2e548f3b218b7e8cbfc10d38a661",
    b"src/assets/bosses/demi-human-queen-and-swordmaster.webp": "393df7dcf9ea529d54068965ab277841fa3a2127dde30d046993384f125fa03b",
    b"src/assets/bosses/demon-in-pain-and-demon-from-below.webp": "e6565640ae868a815cdcfeaa4db5aa0a3516c9a5f8d15eba9d00f14cec2c97b2",
    b"src/assets/bosses/gaping-dragon.webp": "92c1059c49aeab6dab83b69d358cffc82948a9489ca4716b614e30b452adc7e6",
    b"src/assets/bosses/grafted-monarch.webp": "b9cca3d6d02d43d6f44351aa96cb4593b7c327e3fc4cc66f3525dbd9712ccdfd",
    b"src/assets/bosses/great-red-bear.webp": "bc3d7d237e810c735fd941304d851db8dfdabbc6ef0e1daaaa38eb4ab351204e",
    b"src/assets/bosses/nights-cavalry-duo.webp": "0a6f5ac6cbf11cb6aa6197b38122f29ed858a20e1a08ccb8e87dd93fe2683dca",
    b"src/assets/bosses/royal-revenant.webp": "2af8a8d09424a8d8af1f29a77726675eb144cf404bf3540fb4d3f0b03293a084",
    b"src/assets/bosses/smelter-demon.webp": "1b32067c0f1ee18bbc784eb9cefe237edb0d9a9b6b1e0f06f7c25a7913c8474c",
    b"src/assets/bosses/the-dukes-dear-freja.webp": "a13003e365706d305b21146e205be6e346c08be0068bfc4aa393c60b151d43f5",
    b"src/assets/bosses/tibia-mariner.webp": "280d640b7c6e33fd91c76c4fad7e429276b07945b2a96454a2babc7af26a5ae1",
    b"src/assets/bosses/ulcerated-tree-spirit.webp": "4194055e481a57988c9e814263646676187480524380e2f027ed222a374b613a",
    b"src/assets/bosses/valiant-gargoyle.webp": "980270a8dd57ade01dcc54717677cd3d1b338634bc5b9c3e435a73162d3f87d9",
    b"src/assets/bosses/wormface.webp": "1b64dacd1b19cb3e573fe98439782da3da12878e2ec7701640298c7138c5d285",
    b"src/assets/bosses/dancer-of-the-boreal-valley.webp": "0857848030b49ec45aa344c306c9405239d9084c1aa159cc0443fbff195f1917",
    b"src/assets/bosses/death-rite-bird.webp": "7c092ed5866db45e01e98a585b6a1ae0bc0402fadadd19189af4fb48900df1c5",
    b"src/assets/bosses/draconic-tree-sentinel-and-royal-cavalrymen.webp": "1dc6d505e29100641215a79ab7f0510a899e49435b9f84aa33d11cb3bd009812",
    b"src/assets/bosses/dragonkin-soldier.webp": "8e60af22a96c435524cb67943b0728273323de86fcdbcb8f78b663eeb3805dfa",
    b"src/assets/bosses/fallingstar-beast.webp": "6ba80f75767f0e26041a7f6c6e755dd4a4c36eb7c16e21ddfc9aff4dff3878c2",
    b"src/assets/bosses/godskin-duo.webp": "26e95cf100a227c5e36611d2861782c1369eecf512fff08fdee6a2fcc1046cc1",
    b"src/assets/bosses/great-wyrm.webp": "8c57e90f9533fb6a6f80c66077cb9acf50838f8a6dca2e44b2760b6d127f01be",
    b"src/assets/bosses/morgott.webp": "5b63c5898f4a7f1608782b1f796aa6dfb0bb681605701ba41c45bb7cae4a4933",
    b"src/assets/bosses/nameless-king.webp": "04262270f12b820aa80617376b6dc8cc78985c0d888ecd0e799b0dd2163d8c56",
    b"src/assets/bosses/outland-commander.webp": "faf69891632f52f4693c947779421197ae880ba36286014f29c6b53a6676f46a",
    b"src/assets/bosses/ancestor-spirit.webp": "1f9a1840c92ca2a1175d2bf560d6c5ae8b2d6ff844fa011585d8c5aa106b3f4c",
    b"src/assets/bosses/ancient-hero-of-zamor.webp": "50300ffaae7a1fc2fa50a7d27e72a9a4d909622f4acf5c36ef570335d0694b2a",
    b"src/assets/bosses/black-blade-kindred.webp": "8f9475b8e19fc259b09b31a741638ed1391de9e926b7de060620cf66e126375f",
    b"src/assets/bosses/black-knife-assassin.webp": "0ac2afc61486c6a396642b5b9baef2ac2a767541e1eed2f8342beb3902670b13",
    b"src/assets/bosses/demi-human-queen.webp": "83ab11ebc49b6df39629ca6f7f40756960f0a5364793d402a026459109f455f9",
    b"src/assets/bosses/demon-prince.webp": "b50007650f7258480dce6c4b3a0c8b8f4c01708a23786e2a2008d105e59c7d3c",
    b"src/assets/bosses/divine-beast-dancing-lion.webp": "713b0fd268e4f20af0bfbedb211bdd48be56341920cf5bb1e43a40b93452b3c7",
    b"src/assets/bosses/knight-artorias.webp": "6a9148dfee6c0d2a9c8f83098220b71df6dfdfbfce995ecf511b82d4267b2b63",
    b"src/assets/bosses/mohg.webp": "f4c9f5ec5a21d15cc37582cbed5d1e37875392ee904b33d599ff8a8f7ef9c1f5",
    b"src/assets/bosses/tree-sentinel-and-royal-cavalrymen.webp": "10cfc8889aa36c6fcca8ea8b7de27d275fac6a2a5c24bc91173c2918b6d23921",
    b"src/assets/bosses/astel.webp": "f96ff4351f9536a6dbb95a60e5cb869c116d6822e19a213bcd0cfb50a7c04e11",
    b"src/assets/bosses/bloodbane-giant-crows.webp": "f7d7424c84bd5fc3a4f8bd631da2f21862d334242d4d458188e9b1e74e9db7b2",
    b"src/assets/bosses/chief-bloodfiend.webp": "eb6aa8c1bae214187315d8c30c10e5b0257852893c50f44adae647a2d5542457",
    b"src/assets/bosses/chief-purple-fiend.webp": "3ea4771659051859193dc41ff888f3bb6ffbe8698c3bca1faaf637d90ab92bfb",
    b"src/assets/bosses/cleanrot-knights.webp": "fbe1c3f92bc70541de54c8e07bffc4b1553ae16e8e94b7d38be71b0e0f2d22d1",
    b"src/assets/bosses/crucible-knights.webp": "3c20a6f6210f9111a4bd8d066073e048c1e19f2128cb0e816a14d8c55f359d59",
    b"src/assets/bosses/curseblade.webp": "d459e236c684256f5edeaa41b92b6c6337fffa19f22cb3b468cd151c4b99f25f",
    b"src/assets/bosses/demi-human-swordmaster.webp": "7e01e83babb8ca3582c1a8ae940bb7f3c4fdb673b8a5924c45d9bd6dd1842d0d",
    b"src/assets/bosses/divine-beast-warrior.webp": "2cc2889fe7a0a3673e5f5ff107536766b64afd122f968a087cf10bbae1ac8a3b",
    b"src/assets/bosses/draconic-tree-sentinel.webp": "0f0959e115a4f836137d1409a33671e0858d3497621a56d39325cafcee71423d",
    b"src/assets/bosses/elder-inquisitor.webp": "dc5dcc16979b9b69015367f56cb4bfc41970ec18e7ddf50ae97a8ed1abe1544e",
    b"src/assets/bosses/elder-lion.webp": "4937c9e43a805ebedb39ac083a866b1724522f40def18000e0fe4ab3b6934a82",
    b"src/assets/bosses/erdtree-avatar.webp": "9559f1103baeb023dbaad15f9478e77ac46d2b55d755b13ea15f91d968e63688",
    b"src/assets/bosses/fire-knights.webp": "36d7f072ec2cc6dbcfce321828e8b19c37cb8ddaf3da136af638e586cb5e1df1",
    b"src/assets/bosses/fire-prelates.webp": "887fd87882ab39cd3981f23def738f34a331fe8c6ae93aa2fd96bb3f146e8e14",
    b"src/assets/bosses/flying-dragon.webp": "d14498bc519ea7add7fc60a0acdae578a4fda230d2704ee13684561f21c131ad",
    b"src/assets/bosses/ghostflame-dragon.webp": "2bacd338d362f771911cb6b4702465337f4562418908b80892904a281d32e092",
    b"src/assets/bosses/giant-crabs.webp": "dd323a1a0665732ed53e340581bd3d1a6126085278a0361ac0508f00e54c01a4",
    b"src/assets/bosses/giant-crows.webp": "006849e08d5cbdc70cb742fe97706076a3ce80f4cdd0b4b2fbf4c2c8a07921f9",
    b"src/assets/bosses/golden-hippopotamus.webp": "ecf7c6cdbf06e11e7945304118b1486d5fb90262d2101a63749d279408069d09",
    b"src/assets/bosses/grafted-scion.webp": "30d84b96f3403696f9e289a1d7a66f62dbc50dde5277abc986e54728c02ff3b8",
    b"src/assets/bosses/headless-troll.webp": "07851c5cad8a059a4e0b0227d1a125b64c34ed98b009410d35926d7e453499c2",
    b"src/assets/bosses/hornsent.webp": "2ab76da9f207fea50cbbbe98cd96ca280e96fc401c23d5a072256177f134682a",
    b"src/assets/bosses/inquisitor.webp": "8d4836f183a6b5a6dceb7a7f2c0dba80f7342c9cabce13a07b35e0a65109ff93",
    b"src/assets/bosses/leonine-misbegotten.webp": "c2640af5fe6cf61746ad2d8cec9e7fa423bc607b74fc80e5e96ce61561435d67",
    b"src/assets/bosses/magma-wyrm.webp": "beab1d515f857415c52fc7ebf73887a3dd9fb639701031de64adb1017b17a6b1",
    b"src/assets/bosses/mimic-tears.webp": "3286b5ea9f879daa235eee79a70573ba2d6a0281817c386c0d1054ed316d2a07",
    b"src/assets/bosses/miranda-blossom.webp": "b1844fe63d472fafbc4685aa33c5dbee45600b25d81b6db84f8216e5b864d8fe",
    b"src/assets/bosses/mountaintop-ice-dragon.webp": "f17fcb5363debbea7a8d4aae064bb7a6333c4d653bb2777edb70729d735b82d6",
    b"src/assets/bosses/nights-cavalry.webp": "fac63d1464c36520880783f6ebe6b8013e37ec87271bdad1a90a86820edb8f29",
    b"src/assets/bosses/putrid-avatar.webp": "9464d60e32ef648dc04dd5bcdfd5b267293cada2d3453a87997b7ed41d03fd32",
    b"src/assets/bosses/red-wolf.webp": "685ab589c8defcc83236ed9035bdbb00ba001a42e1a459bca161a4081e48b7cd",
    b"src/assets/bosses/royal-carian-knight.webp": "a08b19fc0c9eebb54e11b56b1d6c1635ed6db01ba14020916030e817a3edff56",
    b"src/assets/bosses/snowfield-trolls.webp": "f44e27eb4ae5c0b5c18b6868d78c0f55cf28683bde00b8f48e025562baed3dbe",
    b"src/assets/bosses/spider-scorpions.webp": "4a1aecb5b66ab0238372a303d0b16e3144f174a60b9f330bf89b4ec54337ba8d",
    b"src/assets/bosses/spiritcaller-snail.webp": "10c03ff3fae52da51f5bbec3e52b7383c27c72617ca01ec654afea3e9591dcfb",
    b"src/assets/bosses/tree-sentinel.webp": "b2abf0abf47489acddc4a6aea2f3ff444e1c4811af161fa8bac6f31520690896",
}


def risky_name(name):
    parts = name.lower().split(b"/")
    return (
        not LOCAL_DIRECTORIES.isdisjoint(parts)
        or LOCAL_FILENAME.search(parts[-1]) is not None
        or contains_steam_id(name)
    )


def content_issue(data):
    if data.startswith((b"BND3", b"BND4")):
        return "save container"
    if PEM_PAYLOAD.search(data) or any(
        not match[0].startswith(b"-----") for match in PRIVATE_BYTES.finditer(data)
    ):
        return "credential-shaped content"
    if contains_steam_id(data):
        return "player identifier"
    if looks_like_local_export(data):
        return "parsed save or planner export"
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return "unreviewed binary"
    return "unreviewed binary" if b"\x00" in data else None


def git(repository, *args):
    return subprocess.check_output(["git", *args], cwd=repository)


def scan_tracked(repository):
    findings = Counter()
    scanned = 0
    for entry in git(repository, "ls-files", "--stage", "-z").split(b"\0"):
        if not entry:
            continue
        metadata, name = entry.split(b"\t", 1)
        mode, object_id, stage = metadata.split(b" ")
        if stage != b"0" or mode not in {b"100644", b"100755"}:
            findings["unreviewed Git entry type"] += 1
            continue
        scanned += 1
        if risky_name(name):
            findings["private path pattern"] += 1
            continue
        data = git(repository, "cat-file", "blob", object_id.decode("ascii"))
        if name in REVIEWED_BINARIES and sha256(data).hexdigest() == REVIEWED_BINARIES[name]:
            continue
        issue = content_issue(data)
        if issue:
            findings[issue] += 1
    return scanned, findings


if __name__ == "__main__":
    count, findings = scan_tracked(REPOSITORY)
    if findings:
        totals = ", ".join(f"{category} ({number})" for category, number in sorted(findings.items()))
        raise SystemExit(f"Tracked-file privacy check failed. {totals}")
    print(f"Checked indexed paths and contents for {count} tracked files")
