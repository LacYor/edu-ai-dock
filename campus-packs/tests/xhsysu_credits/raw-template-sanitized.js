<script>
  // Sanitized excerpt of the real JS-template response shape; IDs/dates/student info removed.
  $("<ul id='ulROOT'><li id='liROOT' class='' fxfyqjd_id='' xfyqzjdgx='' " + getJdgx('') + ">" +
    "<div class='title' data-content=''" +
    " xfyqjd_id='ROOT' jdkcsx='' leaf='' sfmjd='' ><p class='title1' id='pROOT' yxxf='0.0' yqzdxf='50' sftg='0'>" +
    "示例专业&nbsp;" + $.i18n.get('yqxf')/* 要求学分 */ + ":50.0&nbsp;" + $.i18n.get('hdxf')/* 获得学分 */ + ":0.0&nbsp;&nbsp;" +
    "<span id='showKcROOT'></span></p></div></li></ul>").appendTo($("#liROOT"));
  // Same node appears again in another server-rendered conditional branch; valid nodes are deduplicated by id.
  $("<ul id='ulROOT'><li id='liROOT' class='' fxfyqjd_id='' xfyqzjdgx='' " + getJdgx('') + ">" +
    "<div class='title' data-content=''" +
    " xfyqjd_id='ROOT' jdkcsx='' leaf='' sfmjd='' ><p class='title1' id='pROOT' yxxf='0.0' yqzdxf='50' sftg='0'>" +
    "示例专业&nbsp;" + $.i18n.get('yqxf')/* 要求学分 */ + ":50.0&nbsp;" + $.i18n.get('hdxf')/* 获得学分 */ + ":0.0&nbsp;&nbsp;" +
    "<span id='showKcROOT'></span></p></div></li></ul>").appendTo($("#liROOT"));

  $("<ul id='ulROOT'><li id='liP' class='' fxfyqjd_id='ROOT' xfyqzjdgx='1' " + getJdgx('1') + ">" +
    "<div class='title' data-content=''" +
    " xfyqjd_id='P' jdkcsx='' leaf='' sfmjd='0' ><p class='title1' id='pP' yxxf='' yqzdxf='30.5' sftg='0'>" +
    "公共基础课程&nbsp;" + $.i18n.get('yqxf')/* 要求学分 */ + ":30.5&nbsp;" + $.i18n.get('hdxf')/* 获得学分 */ + ":&nbsp;&nbsp;" +
    "<span id='showKcP'></span></p></div></li></ul>").appendTo($("#liP"));

  $("<ul id='ulP'><li id='liC' class='' fxfyqjd_id='P' xfyqzjdgx='' " + getJdgx('') + ">" +
    "<div jdkcsx='1' class='title' xfyqjd_id='C' sfmjd='1'>" +
    "<p yqzdxf='30.5' sftg='0' class='title1' yxxf='12.5' id='pC'>" +
    "'专业必修课程&nbsp;' + $.i18n.get('yqxf')/* 要求学分 */ + ":30.5&nbsp;" + $.i18n.get('hdxf')/* 获得学分 */ + ":12.5&nbsp;&nbsp;" +
    "<span id='showKcC'></span></p></div></li></ul>").appendTo($("#liC"));

  $("<ul id='ulROOT'><li id='liB' class='' fxfyqjd_id='ROOT' xfyqzjdgx=''><div class='title' xfyqjd_id='B' jdkcsx=''><p class='title1' yqzdxf='20' yxxf='5.0'>" +
    "专业选修课程&nbsp;要求学分:20.0&nbsp;获得学分:5.0&nbsp;&nbsp;未获得学分:15.0&nbsp;<span id='showKcB'></span></p></div></li></ul>").appendTo($("#liB"));

  $("<ul id='ulB'><li id='liB1' class='' fxfyqjd_id='B' xfyqzjdgx=''><div class='title' xfyqjd_id='B1' jdkcsx='1'><p class='title1' yqzdxf='0' yxxf='0.0'>" +
    "专业能力拓展模块&nbsp;要求学分:0.0&nbsp;获得学分:0.0&nbsp;&nbsp;未获得学分:0.0&nbsp;<span id='showKcB1'></span></p></div></li></ul>").appendTo($("#liB1"));
</script>
